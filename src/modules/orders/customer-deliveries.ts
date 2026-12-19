import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../auth.js';
import { getDb } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { pageQuery, nextCursor } from '../../platform/pagination.js';
import { erpId } from '../catalog/erp-products.js';
import { AppError } from '../../platform/errors.js';
import { retailerWhatsappMatch, retailerWhatsappNumber } from '../accounts/retailer-phone.js';
import { deliveryMasterFields, deliveryMasterJoins, deliveryStockMasterFields, deliveryStockMasterJoins } from './delivery-masters.js';
import { deliveryReviewEligibility } from '../reviews/delivery-review-policy.js';

// The phone is always loaded from the signed-in, verified customer record.
// EXISTS includes every matching retailer without duplicating delivery headers.
export function deliveryOwner(userId: string) {
  return Prisma.sql`EXISTS (SELECT 1 FROM dbo.tbl_Retailers_Master r
    JOIN dbo.tbl_ec_customers c ON c.id = ${userId} AND c.phoneVerifiedAt IS NOT NULL AND c.isActive = 1
    ${retailerWhatsappNumber}
    WHERE r.Retailer_Id = g.Retailer_Id
      AND ${retailerWhatsappMatch(Prisma.sql`c.phoneE164`)})`;
}

export async function readCustomerDeliveries(storefrontId: string, userId: string, query: z.infer<typeof pageQuery>, deliveryId?: string) {
  const { page, limit, cursor } = query;
  if (cursor) erpId.parse(cursor.id);
  const rows = await getDb().$queryRaw<{ id: string; createdAt: Date; details: string }[]>(Prisma.sql`
    SELECT CONVERT(varchar(30), g.Do_Id) AS id,
      COALESCE(g.Do_Date, CONVERT(date, '19000101')) AS createdAt,
      (SELECT g.*, ${deliveryMasterFields}, JSON_QUERY((SELECT s.*, ${deliveryStockMasterFields}, ${deliveryReviewEligibility()}, CONVERT(varchar(30), s.DO_St_Id) AS id,
          CONVERT(varchar(30), s.Item_Id) AS productId,
          JSON_QUERY((SELECT v.id, v.stars, v.comment, v.updatedAt FROM dbo.tbl_ec_delivery_reviews v
            WHERE v.storefrontId = ${storefrontId} AND v.userId = ${userId} AND v.deliveryStockId = s.DO_St_Id
              AND v.deliveryId = g.Do_Id AND v.legacyProductId = s.Item_Id
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER)) AS review
        FROM dbo.tbl_Sales_Delivery_Stock_Info s ${deliveryStockMasterJoins}
        WHERE s.Delivery_Order_Id = g.Do_Id
        ORDER BY s.S_No, s.DO_St_Id FOR JSON PATH, INCLUDE_NULL_VALUES)) AS items
        FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES) AS details
    FROM dbo.tbl_Sales_Delivery_Gen_Info g
    ${deliveryMasterJoins}
    WHERE ${deliveryOwner(userId)}
    ${deliveryId ? Prisma.sql`AND g.Do_Id = ${BigInt(deliveryId)}` : Prisma.empty}
    ${cursor ? Prisma.sql`AND (COALESCE(g.Do_Date, CONVERT(date, '19000101')) < ${new Date(cursor.createdAt)}
      OR (COALESCE(g.Do_Date, CONVERT(date, '19000101')) = ${new Date(cursor.createdAt)} AND g.Do_Id < ${BigInt(cursor.id)}))` : Prisma.empty}
    ORDER BY COALESCE(g.Do_Date, CONVERT(date, '19000101')) DESC, g.Do_Id DESC
    OFFSET ${(page - 1) * limit} ROWS FETCH NEXT ${limit + 1} ROWS ONLY
  `);
  return { items: rows.slice(0, limit).map(row => ({ ...JSON.parse(row.details), id: row.id, createdAt: row.createdAt })),
    nextPage: !cursor && rows.length > limit ? page + 1 : null,
    nextCursor: rows.length > limit ? nextCursor(rows[limit - 1]) : null };
}

export const deliveryRoutes = Router();
deliveryRoutes.get('/me/deliveries', async (req, res) => {
  const session = await authenticate(req, res);
  if (!session) return;
  res.json(await readCustomerDeliveries(session.storefrontId, session.userId, pageQuery.parse(req.query)));
});
deliveryRoutes.get('/me/deliveries/:id', async (req, res) => {
  const session = await authenticate(req, res);
  if (!session) return;
  const result = await readCustomerDeliveries(session.storefrontId, session.userId, { page: 1, limit: 1, cursor: undefined }, erpId.parse(req.params.id));
  if (!result.items.length) throw new AppError(404, 'DELIVERY_NOT_FOUND', 'Purchased delivery not found');
  res.json(result.items[0]);
});
