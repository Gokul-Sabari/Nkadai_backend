import { z } from 'zod';
import { getDb } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';

export const erpId = z.string().regex(/^[1-9]\d{0,18}$/).refine(value => /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n);
export const masterQuery = z.object({
  brandId: z.coerce.number().int().positive().max(2147483647).optional(),
  packId: z.coerce.number().int().positive().max(2147483647).optional(),
  posBrandId: z.coerce.number().int().positive().max(2147483647).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30), cursor: erpId.optional(),
});
type MasterProduct = Record<string, unknown> & { legacyProductId: bigint; name: string | null; productCode: string | null;
  brandId: number | null; brandName: string | null; productGroupId: number | null;
  productGroupName: string | null; price: unknown };
function serializeMasterValue(value: unknown): unknown {
  if (typeof value === 'bigint' || Prisma.Decimal.isDecimal(value)) return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializeMasterValue);
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializeMasterValue(item)]));
  return value;
}
export function masterProduct(row: MasterProduct) {
  return { ...(serializeMasterValue(row) as Record<string, unknown>), id: row.legacyProductId.toString(), legacyProductId: row.legacyProductId.toString(),
    kind: 'PRODUCT', price: row.price == null ? null : String(row.price), currency: 'INR' };
}
export async function readMasterProducts(limit: number, cursor?: string, brandId?: number, productId?: string, packId?: number, posBrandId?: number) {
  return getDb().$queryRaw<MasterProduct[]>(Prisma.sql`
    SELECT TOP (${limit}) m.*, pack.Pack AS packName, pack.Company_Id AS packCompanyId,
      pos.POS_Brand_Name AS posBrandName, m.Product_Id AS legacyProductId, m.Product_Name AS name,
      m.Product_Code AS productCode, m.Brand AS brandId, b.name AS brandName,
      m.Product_Group AS productGroupId, g.name AS productGroupName, m.Product_Rate AS price
    FROM dbo.tbl_Product_Master m
    LEFT JOIN (SELECT Brand_Id, MIN(Brand_Name) AS name FROM dbo.tbl_Brand_Master
      GROUP BY Brand_Id HAVING COUNT(*) = 1) b ON b.Brand_Id = m.Brand
    LEFT JOIN (SELECT Pro_Group_Id, MIN(Pro_Group) AS name FROM dbo.tbl_Product_Group
      GROUP BY Pro_Group_Id HAVING COUNT(*) = 1) g ON g.Pro_Group_Id = m.Product_Group
    LEFT JOIN (SELECT Pack_Id, MIN(Pack) AS Pack, MIN(Company_Id) AS Company_Id
      FROM dbo.tbl_Pack_Master GROUP BY Pack_Id HAVING COUNT(*) = 1) pack ON pack.Pack_Id = m.Pack_Id
    LEFT JOIN (SELECT POS_Brand_Id, MIN(POS_Brand_Name) AS POS_Brand_Name
      FROM dbo.tbl_POS_Brand GROUP BY POS_Brand_Id HAVING COUNT(*) = 1) pos ON pos.POS_Brand_Id = m.Pos_Brand_Id
    WHERE m.IsActive = 1
      AND m.Product_Id IN (SELECT Product_Id FROM dbo.tbl_Product_Master GROUP BY Product_Id HAVING COUNT(*) = 1)
      ${cursor ? Prisma.sql`AND m.Product_Id > ${BigInt(cursor)}` : Prisma.empty}
      ${brandId === undefined ? Prisma.empty : Prisma.sql`AND m.Brand = ${brandId}`}
      ${packId === undefined ? Prisma.empty : Prisma.sql`AND m.Pack_Id = ${packId}`}
      ${posBrandId === undefined ? Prisma.empty : Prisma.sql`AND m.Pos_Brand_Id = ${posBrandId}`}
      ${productId ? Prisma.sql`AND m.Product_Id = ${BigInt(productId)}` : Prisma.empty}
    ORDER BY m.Product_Id
  `);
}

