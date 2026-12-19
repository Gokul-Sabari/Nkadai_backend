import { getDb } from '../../db.js';
import { nextCursor, pageQuery } from '../../platform/pagination.js';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { retailerWhatsappMatch, retailerWhatsappNumber } from '../accounts/retailer-phone.js';

// ERP ownership comes exclusively from the authenticated customer's verified phone.
// Also recognizes Indian national mobile numbers stored without +91.
export async function listCustomerOrders(userId: string, query: z.infer<typeof pageQuery>) {
  const db = getDb();
  const customer = await db.user.findUnique({ where: { id: userId }, select: { phoneE164: true, phoneVerifiedAt: true } });
  const empty = { items: [], nextPage: null, nextCursor: null };
  if (!customer?.phoneVerifiedAt) return empty;
  const { page, limit, cursor } = query;
  if (cursor && !/^\d+$/.test(cursor.id)) return empty;
  const rows = await db.$queryRaw<{ id: string; createdAt: Date; details: string }[]>`
    SELECT CONVERT(varchar(30), g.So_Id) AS id,
      COALESCE(g.So_Date, CONVERT(date, '19000101')) AS createdAt,
      (SELECT g.*,
        JSON_QUERY((SELECT s.* FROM dbo.tbl_Sales_Order_Stock_Info s
          WHERE s.Sales_Order_Id = g.So_Id ORDER BY s.S_No, s.SO_St_Id
          FOR JSON PATH, INCLUDE_NULL_VALUES)) AS items
        FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS details
    FROM dbo.tbl_Sales_Order_Gen_Info g
    WHERE EXISTS (
      SELECT 1 FROM dbo.tbl_Retailers_Master r
      ${retailerWhatsappNumber}
      WHERE r.Retailer_Id = g.Retailer_Id
        AND ${retailerWhatsappMatch(Prisma.sql`${customer.phoneE164}`)}
    ) AND (${cursor ? 1 : 0} = 0
      OR COALESCE(g.So_Date, CONVERT(date, '19000101')) < ${cursor ? new Date(cursor.createdAt) : new Date('1900-01-01')}
      OR (COALESCE(g.So_Date, CONVERT(date, '19000101')) = ${cursor ? new Date(cursor.createdAt) : new Date('1900-01-01')}
        AND g.So_Id < CONVERT(bigint, ${cursor?.id ?? '0'})))
    ORDER BY COALESCE(g.So_Date, CONVERT(date, '19000101')) DESC, g.So_Id DESC
    OFFSET ${(page - 1) * limit} ROWS FETCH NEXT ${limit + 1} ROWS ONLY
  `;
  return {
    items: rows.slice(0, limit).map(row => ({ ...JSON.parse(row.details), id: row.id, createdAt: row.createdAt })),
    nextPage: !cursor && rows.length > limit ? page + 1 : null,
    nextCursor: rows.length > limit ? nextCursor(rows[limit - 1]) : null,
  };
}
