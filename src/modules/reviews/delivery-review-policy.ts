import { Prisma } from '../../generated/prisma/client.js';

export function deliveryReviewPolicy() {
  const deliveryStatus = process.env.REVIEW_DELIVERY_STATUS;
  const cancelStatus = process.env.REVIEW_ACTIVE_CANCEL_STATUS;
  if (!deliveryStatus || !/^\d+$/.test(deliveryStatus) || !Number.isSafeInteger(Number(deliveryStatus)) || !cancelStatus) return null;
  return { deliveryStatus: Number(deliveryStatus), cancelStatus };
}

// g and s refer to the delivery header and purchased stock row in both APIs.
export function deliveryReviewEligibility() {
  const policy = deliveryReviewPolicy();
  if (!policy) return Prisma.sql`CAST(0 AS bit) AS canReview,
    'REVIEW_STATUS_NOT_CONFIGURED' AS reviewEligibilityReason`;
  return Prisma.sql`CAST(CASE WHEN g.Cancel_status = ${policy.cancelStatus}
      AND g.Delivery_Status = ${policy.deliveryStatus} AND s.Bill_Qty > 0 AND s.Item_Id > 0
      THEN 1 ELSE 0 END AS bit) AS canReview,
    CASE WHEN g.Cancel_status IS NULL OR g.Cancel_status <> ${policy.cancelStatus} THEN 'PURCHASE_NOT_COMPLETED'
      WHEN g.Delivery_Status IS NULL OR g.Delivery_Status <> ${policy.deliveryStatus} THEN 'PURCHASE_NOT_DELIVERED'
      WHEN s.Bill_Qty IS NULL OR s.Bill_Qty <= 0 OR s.Item_Id IS NULL OR s.Item_Id <= 0 THEN 'PURCHASE_ITEM_INVALID'
      ELSE NULL END AS reviewEligibilityReason`;
}
