import { getDb } from '../../db.js';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.js';
import { allocateComboPrice } from '../../combo-pricing.js';
import { productInclude } from '../profiles/service.js';
import { AppError, errorCode, retryTransaction } from '../../platform/errors.js';
import { cents, digest, money, selection, type Selection } from './contracts.js';

export async function priceSelection(storefrontId: string, input: Selection) {
  const productIds = input.lines.flatMap(line => line.kind === 'PRODUCT' ? [line.productId] : []);
  const comboIds = input.lines.flatMap(line => line.kind === 'COMBO' ? [line.comboId] : []);
  const [listings, combos] = await Promise.all([
    getDb().storefrontProduct.findMany({ where: { storefrontId, productId: { in: productIds }, isPublished: true, storefront: { isActive: true } }, include: { product: { include: productInclude } } }),
    getDb().combo.findMany({ where: { storefrontId, id: { in: comboIds }, isPublished: true, storefront: { isActive: true } }, include: { items: { include: { listing: { include: { product: { include: productInclude } } } }, orderBy: { productId: 'asc' } } } }),
  ]);
  const allProducts = [...listings.map(row => row.product), ...combos.flatMap(combo => combo.items.map(item => item.listing.product))];
  const legacyIds = [...new Set(allProducts.map(p => p.legacyProductId))];
  if (!legacyIds.length) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Published products were not found');
  const masters = await getDb().$queryRaw<{ legacyProductId: bigint; rate: Prisma.Decimal | null }[]>(Prisma.sql`
    SELECT Product_Id AS legacyProductId, Product_Rate AS rate FROM dbo.tbl_Product_Master
    WHERE Product_Id IN (${Prisma.join(legacyIds)}) AND IsActive = 1
  `);
  function master(id: bigint) {
    const matches = masters.filter(row => row.legacyProductId === id);
    if (matches.length !== 1) throw new AppError(409, 'ERP_PRODUCT_UNAVAILABLE', 'ERP product is missing, inactive or ambiguous');
    return matches[0];
  }
  let total = 0n;
  const lines = input.lines.map(line => {
    if (line.kind === 'PRODUCT') {
      const listing = listings.find(row => row.productId === line.productId);
      if (!listing) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Published product was not found');
      const source = master(listing.product.legacyProductId);
      const rate = listing.priceOverride ?? source.rate;
      if (rate === null) throw new AppError(409, 'PRICE_MISSING', 'Product has no selling price');
      const unitPrice = money(cents(rate.toString()));
      total += cents(unitPrice) * BigInt(line.quantity);
      return { kind: 'PRODUCT' as const, productId: listing.productId, comboId: null, quantity: line.quantity,
        productName: listing.product.name, legacyProductId: listing.product.legacyProductId.toString(), unitPrice, components: [] };
    }
    const combo = combos.find(row => row.id === line.comboId);
    if (!combo || combo.items.length < 2 || combo.items.some(item => !item.listing.isPublished)) throw new AppError(409, 'COMBO_UNAVAILABLE', 'Combo is unavailable');
    if (combo.currency !== 'INR') throw new AppError(422, 'CURRENCY_MISMATCH', 'This checkout supports INR only');
    const unitPrice = money(cents(combo.price.toString()));
    total += cents(unitPrice) * BigInt(line.quantity);
    const allocations = allocateComboPrice(unitPrice, combo.items.map(item => ({ productId: item.productId, allocationWeight: item.allocationWeight.toString() })));
    return { kind: 'COMBO' as const, productId: null, comboId: combo.id, quantity: line.quantity, productName: combo.name,
      legacyProductId: null, unitPrice, components: combo.items.map(item => {
        master(item.listing.product.legacyProductId);
        // Remove BigInt ERP IDs before serializing immutable profile snapshots.
        const { sweet, hot, salt, umami, strength, caloriesPer100g, flavours } = item.listing.product;
        return { productId: item.productId, productName: item.listing.product.name, quantity: item.quantity, gramsPerUnit: item.gramsPerUnit,
          legacyProductId: item.listing.product.legacyProductId.toString(),
          allocatedAmountPerCombo: allocations.find(a => a.productId === item.productId)!.allocatedAmountPerCombo,
          profileJson: JSON.stringify({ sweet, hot, salt, umami, strength, caloriesPer100g, flavours: [...flavours].sort((a,b) => a.flavour.name.localeCompare(b.flavour.name)) }) };
      }) };
  });
  const billingRows = lines.reduce((sum, line) => sum + (line.kind === 'COMBO' ? line.components.length : 1), 0);
  if (billingRows > 100) throw new AppError(422, 'ORDER_TOO_LARGE', 'Use at most 100 underlying product lines per order');
  if (Buffer.byteLength(JSON.stringify(lines), 'utf8') > 512 * 1024) throw new AppError(422, 'ORDER_TOO_LARGE', 'Order profile snapshots exceed the supported size');
  return { input, lines, subtotal: money(total), currency: 'INR' as const };
}

export async function createQuote(storefrontId: string, userId: string, input: Selection) {
  const plan = await priceSelection(storefrontId, input);
  const quote = await getDb().checkoutQuote.create({ data: { storefrontId, userId, subtotal: plan.subtotal,
    payloadJson: JSON.stringify(plan), expiresAt: new Date(Date.now() + 5 * 60000) } });
  return { id: quote.id, subtotal: plan.subtotal, currency: plan.currency, expiresAt: quote.expiresAt,
    lines: plan.lines, totalsStatus: 'SUBTOTAL_ONLY', message: 'Stock, taxes, delivery and final invoice require ERP confirmation. This is not a payment or placed order.' };
}

export async function submitOrder(storefrontId: string, userId: string, requestKey: string, input: { quoteId: string; shippingAddress: string }) {
  const db = getDb();
  const key = { storefrontId, userId, requestKey };
  const payloadDigest = digest(input);
  async function existing() {
    const row = await db.orderSubmission.findUnique({ where: { storefrontId_userId_requestKey: key }, include: { order: true } });
    if (!row) return null;
    if (row.payloadDigest !== payloadDigest) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Request key was already used with different input');
    return { order: row.order, replayed: true };
  }
  const replay = await existing();
  if (replay) return replay;
  const quote = await db.checkoutQuote.findFirst({ where: { id: input.quoteId, storefrontId, userId, expiresAt: { gt: new Date() } } });
  if (!quote) throw new AppError(404, 'QUOTE_UNAVAILABLE', 'Quote is missing or expired');
  const saved = JSON.parse(quote.payloadJson) as Awaited<ReturnType<typeof priceSelection>>;
  const fresh = await priceSelection(storefrontId, selection.parse(saved.input));
  if (digest(fresh) !== digest(saved)) throw new AppError(409, 'QUOTE_CHANGED', 'Catalogue or price changed; request a new quote');
  try {
    return await retryTransaction(() => db.$transaction(async tx => {
      if (quote.expiresAt.getTime() <= Date.now()) throw new AppError(409, 'QUOTE_EXPIRED', 'Request a new quote');
      const customer = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, phoneE164: true } });
      const purchaseLines = fresh.lines.map(line => ({ ...line, orderItemId: randomUUID() }));
      const order = await tx.order.create({ data: { storefrontId, userId, status: 'ERP_PENDING', currency: fresh.currency,
        items: { create: purchaseLines.map(line => ({ id: line.orderItemId, storefrontId, productId: line.productId, comboId: line.comboId,
          productName: line.productName, quantity: line.quantity, unitPrice: line.unitPrice,
          components: { create: line.components.map(({ legacyProductId: _legacy, ...component }) => { void _legacy; return { ...component, storefrontId }; }) },
        })) },
      }, include: { items: { include: { components: true } } } });
      await tx.orderSubmission.create({ data: { ...key, orderId: order.id, quoteId: quote.id, payloadDigest } });
      await tx.outboxTask.create({ data: { kind: 'ERP_ORDER', aggregateId: order.id, payloadJson: JSON.stringify({
        version: 1, orderId: order.id, storefrontId, customer, shippingAddress: input.shippingAddress,
        currency: fresh.currency, subtotal: fresh.subtotal,
        lines: order.items.map(item => {
          const line = purchaseLines.find(row => row.orderItemId === item.id)!;
          return { ...line, components: item.components.map(component => ({ ...line.components.find(c => c.productId === component.productId), componentId: component.id })) };
        }),
      }) } });
      return { order: { id: order.id, storefrontId, userId, status: order.status, currency: order.currency, createdAt: order.createdAt }, replayed: false };
    }));
  } catch (error) {
    if (errorCode(error) === 'P2002') {
      const recovered = await existing();
      if (recovered) return recovered;
      throw new AppError(409, 'QUOTE_USED', 'This quote was already submitted');
    }
    throw error;
  }
}
