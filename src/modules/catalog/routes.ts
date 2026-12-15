import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { productInclude } from '../profiles/service.js';
import { comboProfile } from '../../combos.js';
import { catalogCache } from '../../platform/cache.js';
import { config } from '../../platform/config.js';

export const catalogRoutes = Router();
const query = z.object({ storefrontId: z.string().min(1).max(100), limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().min(1).max(100).optional() });

catalogRoutes.get('/products', async (req, res) => {
  const { storefrontId, limit, cursor } = query.parse(req.query);
  const result = await catalogCache.get(`products:${JSON.stringify([storefrontId,limit,cursor])}`, config.CATALOG_CACHE_TTL_MS, async () => {
    const db = getDb();
    const rows = await db.product.findMany({ where: {
      ...(cursor ? { id: { gt: cursor } } : {}),
      listings: { some: { storefrontId, isPublished: true, storefront: { isActive: true } } },
    }, include: productInclude, orderBy: { id: 'asc' }, take: limit + 1 });
    const products = rows.slice(0, limit);
    if (!products.length) return { items: [], nextCursor: null };
    const masters = await db.$queryRaw<{ id: string; legacyName: string | null; productCode: string | null; brandId: number | null; productGroupId: number | null; masterPrice: unknown; sellingPrice: unknown }[]>(Prisma.sql`
      SELECT p.id, m.Product_Name AS legacyName, m.Product_Code AS productCode,
             m.Brand AS brandId, m.Product_Group AS productGroupId, m.Product_Rate AS masterPrice,
             COALESCE(sp.priceOverride, m.Product_Rate) AS sellingPrice
      FROM dbo.tbl_ec_product_profiles p JOIN dbo.tbl_Product_Master m ON m.Product_Id = p.legacyProductId
      JOIN dbo.tbl_ec_storefront_products sp ON sp.productId = p.id
      WHERE sp.storefrontId = ${storefrontId} AND sp.isPublished = 1
        AND p.id IN (${Prisma.join(products.map(p => p.id))}) AND m.IsActive = 1
    `);
    const index = new Map<string, typeof masters>();
    for (const master of masters) index.set(master.id, [...(index.get(master.id) ?? []), master]);
    return { items: products.flatMap(product => {
      const matches = index.get(product.id) ?? [];
      return matches.length === 1 ? [{ ...product, kind: 'PRODUCT', price: matches[0].sellingPrice, currency: 'INR', legacyProductId: product.legacyProductId.toString(), master: matches[0] }] : [];
    }), nextCursor: rows.length > limit ? products[products.length - 1].id : null };
  });
  if (result.nextCursor) res.set('X-Next-Cursor', result.nextCursor);
  res.json(result.items);
});

catalogRoutes.get('/combos', async (req, res) => {
  const { storefrontId, limit, cursor } = query.parse(req.query);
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
  if (result.nextCursor) res.set('X-Next-Cursor', result.nextCursor);
  res.json(result.items);
});
