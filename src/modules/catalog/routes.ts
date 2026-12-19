import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb } from '../../db.js';
import { erpId, masterQuery, masterProduct, readMasterProducts } from './erp-products.js';
import { productInclude } from '../profiles/service.js';
import { comboProfile } from '../../combos.js';
import { catalogCache } from '../../platform/cache.js';
import { config } from '../../platform/config.js';
import { AppError } from '../../platform/errors.js';
import { id } from './contracts.js';

export const catalogRoutes = Router();
const storefrontIdInput = z.string().trim().min(1).max(100).refine(value => !/[{}]/.test(value),
  'Replace {{storefrontId}} with an actual storefront ID. In Postman, set the storefrontId variable; in Swagger, paste the ID itself.');
const query = z.object({ storefrontId: storefrontIdInput.optional(), limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().min(1).max(100).optional() });

function sendCataloguePage(res: Response, items: unknown[], nextCursor: string | null, resource: string) {
  if (nextCursor) res.set('X-Next-Cursor', nextCursor);
  res.json({ items, nextCursor, message: items.length ? `${resource} retrieved successfully.` :
    nextCursor ? 'No data available on this page. Continue with nextCursor.' : 'No data available.' });
}

catalogRoutes.use(['/products', '/combos', '/flavours'], async (req, res, next) => {
  if (req.method === 'GET' && (/^\/api\/products\/?$/.test(req.originalUrl.split('?')[0]) || /^\/api\/products\/[1-9]\d*\/?$/.test(req.originalUrl.split('?')[0]))) { next(); return; }
  const { storefrontId } = query.parse(req.query);
  let resolvedId = storefrontId;
  if (!resolvedId) {
    const stores = await getDb().storefront.findMany({ where: { isActive: true }, select: { id: true }, take: 2 });
    if (stores.length > 1) throw new AppError(400, 'STOREFRONT_REQUIRED', 'Multiple active shops exist. Specify storefrontId.');
    resolvedId = stores[0]?.id;
  }
  const storefront = resolvedId ? await getDb().storefront.findFirst({ where: { id: resolvedId, isActive: true }, select: { id: true } }) : null;
  if (!storefront) throw new AppError(404, 'STOREFRONT_NOT_FOUND', 'Storefront was not found or is inactive. Use an ID from GET /api/storefronts?slug=nkadai.');
  res.locals.storefrontId = storefront.id;
  next();
});

catalogRoutes.get('/storefronts', async (req, res) => {
  const input = z.object({ slug: z.string().max(100).optional(), limit: z.coerce.number().int().min(1).max(100).default(30), cursor: id.optional() }).parse(req.query);
  const rows = await getDb().storefront.findMany({ where: { isActive: true, ...(input.slug ? { slug: input.slug } : {}),
    ...(input.cursor ? { id: { gt: input.cursor } } : {}) }, select: { id: true, slug: true, name: true },
    orderBy: { id: 'asc' }, take: input.limit + 1 });
  sendCataloguePage(res, rows.slice(0, input.limit), rows.length > input.limit ? rows[input.limit - 1].id : null, 'Storefronts');
});

catalogRoutes.get('/flavours', async (req, res) => {
  const { limit, cursor } = query.parse(req.query);
  const storefrontId = res.locals.storefrontId as string;
  const rows = await getDb().flavour.findMany({ where: {
    ...(cursor ? { id: { gt: cursor } } : {}), products: { some: { product: { listings: {
      some: { storefrontId, isPublished: true, storefront: { isActive: true } },
    } } } },
  }, select: { id: true, name: true }, orderBy: { id: 'asc' }, take: limit + 1 });
  sendCataloguePage(res, rows.slice(0, limit), rows.length > limit ? rows[limit - 1].id : null, 'Flavours');
});

catalogRoutes.get('/products', async (req, res) => {
  const { brandId, packId, posBrandId, limit, cursor } = masterQuery.parse(req.query);
  const result = await catalogCache.get(`erp-products:${JSON.stringify([brandId,packId,posBrandId,limit,cursor])}`, config.CATALOG_CACHE_TTL_MS, async () => {
    const rows = await readMasterProducts(limit + 1, cursor, brandId, undefined, packId, posBrandId);
    return { items: rows.slice(0, limit).map(masterProduct),
      nextCursor: rows.length > limit ? rows[limit - 1].legacyProductId.toString() : null };
  });
  sendCataloguePage(res, result.items, result.nextCursor, 'Products');
});

catalogRoutes.get('/products/:id', async (req, res) => {
  const productId = id.parse(req.params.id);
  if (/^[1-9]\d*$/.test(productId)) {
    const rows = await readMasterProducts(1, undefined, undefined, erpId.parse(productId));
    if (!rows.length) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Active ERP product was not found or its ID is ambiguous');
    res.json(masterProduct(rows[0]));
    return;
  }
  const storefrontId = res.locals.storefrontId as string;
  const db = getDb();
  const product = await db.product.findFirst({ where: { id: productId,
    listings: { some: { storefrontId, isPublished: true, storefront: { isActive: true } } },
  }, include: productInclude });
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Published product was not found');
  const masters = await db.$queryRaw<{ legacyName: string | null; productCode: string | null; brandId: number | null;
    productGroupId: number | null; masterPrice: unknown; sellingPrice: unknown }[]>`
    SELECT m.Product_Name AS legacyName, m.Product_Code AS productCode, m.Brand AS brandId,
      m.Product_Group AS productGroupId, m.Product_Rate AS masterPrice,
      COALESCE(sp.priceOverride, m.Product_Rate) AS sellingPrice
    FROM dbo.tbl_Product_Master m JOIN dbo.tbl_ec_product_profiles p ON p.legacyProductId = m.Product_Id
    JOIN dbo.tbl_ec_storefront_products sp ON sp.productId = p.id
    WHERE p.id = ${productId} AND sp.storefrontId = ${storefrontId} AND sp.isPublished = 1 AND m.IsActive = 1
  `;
  if (masters.length !== 1) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'ERP product is missing, inactive or ambiguous');
  res.json({ ...product, kind: 'PRODUCT', legacyProductId: product.legacyProductId.toString(),
    price: masters[0].sellingPrice == null ? null : String(masters[0].sellingPrice), currency: 'INR', master: masters[0] });
});

catalogRoutes.get('/combos', async (req, res) => {
  const { limit, cursor } = query.parse(req.query);
  const storefrontId = res.locals.storefrontId as string;
  const result = await catalogCache.get(`combos:${JSON.stringify([storefrontId,limit,cursor])}`, config.CATALOG_CACHE_TTL_MS, async () => {
    const rows = await getDb().combo.findMany({ where: { storefrontId, isPublished: true, storefront: { isActive: true }, ...(cursor ? { id: { gt: cursor } } : {}) },
      include: { items: { include: { listing: { include: { product: { include: productInclude } } } }, orderBy: { displayOrder: 'asc' } } },
      orderBy: { id: 'asc' }, take: limit + 1 });
    const combos = rows.slice(0, limit);
    return { items: combos.filter(combo => combo.items.length >= 2 && combo.items.every(item => item.listing.isPublished)).map(combo => ({
      ...combo, kind: 'COMBO', items: combo.items.map(item => ({ ...item, listing: { ...item.listing, product: {
        ...item.listing.product, legacyProductId: item.listing.product.legacyProductId.toString(),
      } } })), calculation: comboProfile(combo.items.map(item => ({ quantity: item.quantity, gramsPerUnit: item.gramsPerUnit, product: item.listing.product }))),
    })), nextCursor: rows.length > limit ? combos[combos.length - 1].id : null };
  });
  sendCataloguePage(res, result.items, result.nextCursor, 'Combos');
});

catalogRoutes.get('/combos/:id', async (req, res) => {
  const comboId = id.parse(req.params.id);
  const storefrontId = res.locals.storefrontId as string;
  const combo = await getDb().combo.findFirst({ where: { id: comboId, storefrontId, isPublished: true, storefront: { isActive: true } },
    include: { items: { include: { listing: { include: { product: { include: productInclude } } } }, orderBy: { displayOrder: 'asc' } } } });
  if (!combo || combo.items.length < 2 || combo.items.some(item => !item.listing.isPublished)) {
    throw new AppError(404, 'COMBO_NOT_FOUND', 'Published combo was not found');
  }
  res.json({ ...combo, kind: 'COMBO', items: combo.items.map(item => ({ ...item, listing: { ...item.listing,
    product: { ...item.listing.product, legacyProductId: item.listing.product.legacyProductId.toString() },
  } })), calculation: comboProfile(combo.items.map(item => ({ quantity: item.quantity, gramsPerUnit: item.gramsPerUnit, product: item.listing.product }))) });
});
