import { getDb } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError, retryTransaction } from '../../platform/errors.js';
import { deliveryOwner } from '../orders/customer-deliveries.js';
import { deliveryReviewEligibility, deliveryReviewPolicy } from './delivery-review-policy.js';

export async function saveDeliveryReview(storefrontId: string, userId: string, stockId: string,
  data: { stars: number; comment?: string }) {
  // ERP status meanings are deployment-specific. Enable only with confirmed codes.
  if (!deliveryReviewPolicy()) {
    throw new AppError(503, 'REVIEW_STATUS_NOT_CONFIGURED', 'Purchase review status codes are not configured');
  }
  const review = await retryTransaction(() => getDb().$transaction(async tx => {
    const rows = await tx.$queryRaw<{ deliveryId: bigint; deliveryStockId: bigint; legacyProductId: number;
      canReview: boolean; reviewEligibilityReason: string | null }[]>(Prisma.sql`
      SELECT g.Do_Id AS deliveryId, s.DO_St_Id AS deliveryStockId, s.Item_Id AS legacyProductId,
        ${deliveryReviewEligibility()}
      FROM dbo.tbl_Sales_Delivery_Gen_Info g
      JOIN dbo.tbl_Sales_Delivery_Stock_Info s ON s.Delivery_Order_Id = g.Do_Id
      WHERE s.DO_St_Id = ${BigInt(stockId)}
        AND ${deliveryOwner(userId)}
        AND (SELECT COUNT(*) FROM dbo.tbl_Sales_Delivery_Stock_Info x WHERE x.DO_St_Id = s.DO_St_Id) = 1
        AND (SELECT COUNT(*) FROM dbo.tbl_Sales_Delivery_Gen_Info x WHERE x.Do_Id = g.Do_Id) = 1
    `);
    if (rows.length !== 1) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Eligible purchased delivery item not found');
    const { canReview, reviewEligibilityReason, ...purchase } = rows[0];
    if (!canReview) {
      const code = reviewEligibilityReason ?? 'PURCHASE_NOT_ELIGIBLE';
      const message = code === 'PURCHASE_NOT_DELIVERED' ? 'This purchase has not been marked delivered. Reviews are allowed after delivery.'
        : code === 'PURCHASE_NOT_COMPLETED' ? 'Reviews require a completed, non-cancelled purchase.'
        : 'This purchased item is not eligible for review.';
      throw new AppError(409, code, message);
    }
    return tx.deliveryReview.upsert({
      where: { storefrontId_userId_deliveryStockId: { storefrontId, userId, deliveryStockId: purchase.deliveryStockId } },
      create: { storefrontId, userId, ...purchase, ...data }, update: { ...purchase, ...data },
    });
  }, { isolationLevel: 'Serializable' }));
  return { ...review, deliveryId: review.deliveryId.toString(), deliveryStockId: review.deliveryStockId.toString() };
}
