import { z } from 'zod';
import { getDb } from '../../db.js';
import { AppError } from '../../platform/errors.js';
import { catalogCache } from '../../platform/cache.js';
import { invalidateProfiles } from '../profiles/service.js';
import { productInput, comboInput, storefrontInput } from './contracts.js';
import { Prisma } from '../../generated/prisma/client.js';

export async function upsertProduct(input: z.infer<typeof productInput>) {
  const legacyProductId = BigInt(input.legacyProductId);
  const matches = await getDb().$queryRaw<{ id: bigint }[]>`SELECT Product_Id AS id FROM dbo.tbl_Product_Master WHERE Product_Id = ${legacyProductId} AND IsActive = 1`;
  if (matches.length !== 1) throw new AppError(409, 'ERP_PRODUCT_AMBIGUOUS', 'Choose one unique active ERP product');
  const { flavours, ...facts } = input;
  const result = await getDb().$transaction(async tx => {
    const product = await tx.product.upsert({ where: { legacyProductId }, create: { ...facts, legacyProductId }, update: { ...facts, legacyProductId } });
    await tx.productFlavour.deleteMany({ where: { productId: product.id } });
    for (const flavour of flavours) {
      const saved = await tx.flavour.upsert({ where: { name: flavour.name }, create: { name: flavour.name }, update: {} });
      await tx.productFlavour.create({ data: { productId: product.id, flavourId: saved.id, score: flavour.score } });
    }
    return { ...product, legacyProductId: product.legacyProductId.toString() };
  });
  catalogCache.clear(); invalidateProfiles();
  return result;
}

export async function upsertStorefront(input: z.infer<typeof storefrontInput>) {
  const { legacyBrandIds, legacyProductGroupIds, ...data } = input;
  const brands = [...new Set(legacyBrandIds)], groups = [...new Set(legacyProductGroupIds)];
  if (brands.length) {
    const found = await getDb().$queryRaw<{ id: number }[]>(Prisma.sql`SELECT Brand_Id AS id FROM dbo.tbl_Brand_Master WHERE Brand_Id IN (${Prisma.join(brands)}) GROUP BY Brand_Id HAVING COUNT(*) = 1`);
    if (found.length !== brands.length) throw new AppError(409, 'ERP_BRAND_AMBIGUOUS', 'Brand selector is missing or duplicated in ERP');
  }
  if (groups.length) {
    const found = await getDb().$queryRaw<{ id: number }[]>(Prisma.sql`SELECT Pro_Group_Id AS id FROM dbo.tbl_Product_Group WHERE Pro_Group_Id IN (${Prisma.join(groups)}) GROUP BY Pro_Group_Id HAVING COUNT(*) = 1`);
    if (found.length !== groups.length) throw new AppError(409, 'ERP_GROUP_AMBIGUOUS', 'Product group selector is missing or duplicated in ERP');
  }
  return getDb().$transaction(async tx => {
    const store = await tx.storefront.upsert({ where: { slug: data.slug }, create: data, update: data });
    for (const legacyBrandId of new Set(legacyBrandIds)) await tx.storefrontBrand.upsert({ where: { storefrontId_legacyBrandId: { storefrontId: store.id, legacyBrandId } }, create: { storefrontId: store.id, legacyBrandId }, update: {} });
    for (const legacyProductGroupId of new Set(legacyProductGroupIds)) await tx.storefrontProductGroup.upsert({ where: { storefrontId_legacyProductGroupId: { storefrontId: store.id, legacyProductGroupId } }, create: { storefrontId: store.id, legacyProductGroupId }, update: {} });
    return store;
  });
}

export async function upsertCombo(storefrontId: string, input: z.infer<typeof comboInput>) {
  const result = await getDb().$transaction(async tx => {
    const listings = await tx.storefrontProduct.findMany({ where: { storefrontId, productId: { in: input.items.map(item => item.productId) },
      ...(input.isPublished ? { isPublished: true, storefront: { isActive: true } } : {}),
    } });
    if (listings.length !== input.items.length) throw new AppError(409, 'INVALID_COMBO_CONTENTS', 'All components must be listed in this storefront and published before the combo');
    const { items, ...data } = input;
    const combo = await tx.combo.upsert({ where: { storefrontId_slug: { storefrontId, slug: data.slug } }, create: { ...data, storefrontId }, update: data });
    await tx.comboItem.deleteMany({ where: { comboId: combo.id } });
    await tx.comboItem.createMany({ data: items.map(item => ({ ...item, comboId: combo.id, storefrontId })) });
    return combo;
  });
  catalogCache.clear();
  return result;
}
