import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  orderSubmission: { findUnique: vi.fn(), create: vi.fn() }, checkoutQuote: { findFirst: vi.fn(), create: vi.fn() },
  outboxTask: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  order: { findUniqueOrThrow: vi.fn(), update: vi.fn(), create: vi.fn() }, orderErpLink: { create: vi.fn() }, $transaction: vi.fn(),
  storefrontProduct: { findMany: vi.fn() }, combo: { findMany: vi.fn() }, $queryRaw: vi.fn(), user: { findUniqueOrThrow: vi.fn() },
}));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
vi.mock('../src/platform/config.js', () => ({ config: { ERP_GATEWAY_URL: 'https://erp.example/orders', ERP_GATEWAY_TOKEN: 'private' } }));
import { createQuote, priceSelection, submitOrder } from '../src/modules/orders/service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { processOneTask } from '../src/modules/orders/outbox.js';
import { digest } from '../src/modules/orders/contracts.js';

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  db.$transaction.mockImplementation(fn => fn(db));
});
describe('durable order retry behavior', () => {
  const input = { quoteId: 'quote-a', shippingAddress: 'Customer delivery address' };
  it('returns the existing order before repricing or writing on an idempotent retry', async () => {
    db.orderSubmission.findUnique.mockResolvedValue({ payloadDigest: digest(input), order: { id: 'order-a' } });
    expect(await submitOrder('store-a', 'customer-a', 'same-request-key', input)).toEqual({ order: { id: 'order-a' }, replayed: true });
    expect(db.checkoutQuote.findFirst).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('rejects reusing a request key with different input', async () => {
    db.orderSubmission.findUnique.mockResolvedValue({ payloadDigest: 'different', order: { id: 'order-a' } });
    await expect(submitOrder('store-a', 'customer-a', 'same-request-key', input)).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });
  });
  it('scopes quotes to the authenticated account and rejects expired quotes', async () => {
    db.orderSubmission.findUnique.mockResolvedValue(null);
    db.checkoutQuote.findFirst.mockResolvedValue(null);
    await expect(submitOrder('store-a', 'customer-a', 'same-request-key', input)).rejects.toMatchObject({ code: 'QUOTE_UNAVAILABLE' });
    expect(db.checkoutQuote.findFirst.mock.calls[0][0].where).toMatchObject({ storefrontId: 'store-a', userId: 'customer-a', expiresAt: { gt: expect.any(Date) } });
  });
  const selection = { lines: [{ kind: 'PRODUCT' as const, productId: 'product-a', quantity: 3 }] };
  function catalogue() {
    db.storefrontProduct.findMany.mockResolvedValue([{ productId: 'product-a', priceOverride: null,
      product: { id: 'product-a', name: 'Popcorn', legacyProductId: 42n } }]);
    db.combo.findMany.mockResolvedValue([]);
    db.$queryRaw.mockResolvedValue([{ legacyProductId: 42n, rate: new Prisma.Decimal('0.10') }]);
  }
  it('calculates quote prices from current ERP facts, not client totals', async () => {
    catalogue();
    db.checkoutQuote.create.mockResolvedValue({ id: 'quote-a', expiresAt: new Date() });
    const quote = await createQuote('store-a', 'customer-a', selection);
    expect(quote.subtotal).toBe('0.30');
    expect(quote.totalsStatus).toBe('SUBTOTAL_ONLY');
    expect(db.checkoutQuote.create.mock.calls[0][0].data).toMatchObject({ storefrontId: 'store-a', userId: 'customer-a' });
  });
  it('rejects duplicate or missing ERP logical product IDs at checkout', async () => {
    catalogue();
    db.$queryRaw.mockResolvedValue([{ legacyProductId: 42n, rate: new Prisma.Decimal(1) }, { legacyProductId: 42n, rate: new Prisma.Decimal(1) }]);
    await expect(priceSelection('store-a', selection)).rejects.toMatchObject({ code: 'ERP_PRODUCT_UNAVAILABLE' });
  });
  it('saves the order, idempotency record and outbox request in one database transaction', async () => {
    catalogue();
    const plan = await priceSelection('store-a', selection);
    db.orderSubmission.findUnique.mockResolvedValue(null);
    db.checkoutQuote.findFirst.mockResolvedValue({ id: 'quote-a', payloadJson: JSON.stringify(plan), expiresAt: new Date(Date.now() + 60000) });
    db.user.findUniqueOrThrow.mockResolvedValue({ name: 'Buyer', phoneE164: '+919876543210' });
    db.order.create.mockImplementation(async ({ data }) => ({ ...data, id: 'order-a', createdAt: new Date(), items: data.items.create.map((item: object) => ({ ...item, components: [] })) }));
    const result = await submitOrder('store-a', 'customer-a', 'same-request-key', input);
    expect(result.order.status).toBe('ERP_PENDING');
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.orderSubmission.create.mock.calls[0][0].data.quoteId).toBe('quote-a');
    const outbox = JSON.parse(db.outboxTask.create.mock.calls[0][0].data.payloadJson);
    const createdItemId = db.order.create.mock.calls[0][0].data.items.create[0].id;
    expect(outbox.lines[0].orderItemId).toBe(createdItemId);
    expect(outbox.lines[0].legacyProductId).toBe('42');
  });
  it('requires a fresh quote after a selling price changes', async () => {
    catalogue();
    const plan = await priceSelection('store-a', selection);
    db.orderSubmission.findUnique.mockResolvedValue(null);
    db.checkoutQuote.findFirst.mockResolvedValue({ id: 'quote-a', payloadJson: JSON.stringify(plan), expiresAt: new Date(Date.now() + 60000) });
    db.$queryRaw.mockResolvedValue([{ legacyProductId: 42n, rate: new Prisma.Decimal('0.20') }]);
    await expect(submitOrder('store-a', 'customer-a', 'same-request-key', input)).rejects.toMatchObject({ code: 'QUOTE_CHANGED' });
    expect(db.order.create).not.toHaveBeenCalled();
  });
  const task = { id: 'task-a', aggregateId: 'order-a', attempts: 0, payloadJson: '{"orderId":"order-a"}' };
  it('allows only the worker that claimed the lease to deliver', async () => {
    db.outboxTask.findFirst.mockResolvedValue(task);
    db.outboxTask.updateMany.mockResolvedValue({ count: 0 });
    const send = vi.fn(); vi.stubGlobal('fetch', send);
    expect(await processOneTask()).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });
  it('retains failed deliveries for retry and never creates a false ERP link', async () => {
    db.outboxTask.findFirst.mockResolvedValue(task);
    db.outboxTask.updateMany.mockResolvedValue({ count: 1 });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network timeout')));
    await processOneTask();
    expect(db.outboxTask.updateMany.mock.calls[1][0].data).toMatchObject({ state: 'PENDING', leaseToken: null, lastErrorCode: 'ERP_DELIVERY_OR_RECEIPT_FAILED' });
    expect(db.orderErpLink.create).not.toHaveBeenCalled();
  });
  it('moves repeatedly failing work to a visible dead-letter state', async () => {
    db.outboxTask.findFirst.mockResolvedValue({ ...task, attempts: 7 });
    db.outboxTask.updateMany.mockResolvedValue({ count: 1 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await processOneTask();
    expect(db.outboxTask.updateMany.mock.calls[1][0].data.state).toBe('DEAD');
  });
  it('acknowledges a complete ERP receipt with exact product/component mappings', async () => {
    db.outboxTask.findFirst.mockResolvedValue(task);
    db.outboxTask.updateMany.mockResolvedValue({ count: 1 });
    db.order.findUniqueOrThrow.mockResolvedValue({ id: 'order-a', storefrontId: 'store-a', status: 'ERP_PENDING', items: [
      { id: 'item-single', comboId: null, components: [] },
      { id: 'item-combo', comboId: 'combo-a', components: [{ id: 'component-a' }, { id: 'component-b' }] },
    ] });
    const receipt = { legacyPreOrderId: '123456', lines: [
      { orderItemId: 'item-single', componentId: null, legacySNo: 1 },
      { orderItemId: 'item-combo', componentId: 'component-a', legacySNo: 2 },
      { orderItemId: 'item-combo', componentId: 'component-b', legacySNo: 3 },
    ] };
    const send = vi.fn().mockResolvedValue(Response.json(receipt)); vi.stubGlobal('fetch', send);
    await processOneTask();
    expect(send.mock.calls[0][1].headers['Idempotency-Key']).toBe('order-a');
    expect(db.orderErpLink.create.mock.calls[0][0].data.legacyPreOrderId).toBe(123456n);
    expect(db.order.update).toHaveBeenCalledWith({ where: { id: 'order-a' }, data: { status: 'PLACED' } });
  });
  it('rejects incomplete ERP receipts before creating order links', async () => {
    db.outboxTask.findFirst.mockResolvedValue(task);
    db.outboxTask.updateMany.mockResolvedValue({ count: 1 });
    db.order.findUniqueOrThrow.mockResolvedValue({ id: 'order-a', storefrontId: 'store-a', status: 'ERP_PENDING', items: [{ id: 'item-a', comboId: null, components: [] }] });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ legacyPreOrderId: '123', lines: [{ orderItemId: 'another-order-item', componentId: null, legacySNo: 1 }] })));
    await processOneTask();
    expect(db.orderErpLink.create).not.toHaveBeenCalled();
    expect(db.outboxTask.updateMany.mock.calls.at(-1)![0].data.lastErrorCode).toBe('ERP_MAPPING_INVALID');
  });
});
