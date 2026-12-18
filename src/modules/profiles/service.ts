import { getDb } from '../../db.js';
import { dimensions, type ProductProfile } from '../../calculations.js';
import { purchasedReviewProfile } from '../../combos.js';
import { BoundedCache } from '../../platform/cache.js';

export const productInclude = { flavours: { include: { flavour: true } } };
export const purchaseInclude = { listing: { include: { product: { include: productInclude } } }, components: true };
const profileCache = new BoundedCache(1000);
export function invalidateProfiles() { profileCache.clear(); }

// Pagination bounds per-query materialization and avoids loading an entire
// lifetime purchase history into a Node worker at once.
export async function loadCustomerProfile(storefrontId: string, userId: string, legacyBrandId?: number) {
  return profileCache.get(`${storefrontId}:${userId}:${legacyBrandId ?? 'all'}`, 5000, async () => {
    const sums = Object.fromEntries(dimensions.map(key => [key, 0])) as Record<typeof dimensions[number], number>;
    const flavours: Record<string, number> = Object.create(null);
    let totalStars = 0, reviewCount = 0;
    let cursor: string | undefined;
    while (true) {
      // Select at most 200 brand review IDs in SQL, avoiding a catalogue-sized
      // IN clause and SQL Server's parameter-count limit for large catalogues.
      const brandReviews = legacyBrandId === undefined ? undefined : await getDb().$queryRaw<{ id: string }[]>`
        WITH brandProducts AS (
          SELECT p.id FROM dbo.tbl_ec_product_profiles p
          JOIN dbo.tbl_Product_Master m ON m.Product_Id = p.legacyProductId
          WHERE m.IsActive = 1 GROUP BY p.id
          HAVING COUNT(*) = 1 AND MIN(m.Brand) = ${legacyBrandId}
        )
        SELECT TOP (200) r.id FROM dbo.tbl_ec_reviews r
        JOIN dbo.tbl_ec_order_items i ON i.id = r.orderItemId
        JOIN dbo.tbl_ec_orders o ON o.id = i.orderId AND o.storefrontId = i.storefrontId
        WHERE o.storefrontId = ${storefrontId} AND o.userId = ${userId} AND o.status = 'COMPLETED'
          AND r.id > ${cursor ?? ''}
          AND EXISTS (SELECT 1 FROM dbo.tbl_ec_order_erp_links e JOIN dbo.tbl_ec_order_erp_line_links l ON l.orderId = e.orderId WHERE e.orderId = o.id)
          AND (i.productId IN (SELECT id FROM brandProducts) OR
            (i.comboId IS NOT NULL AND EXISTS (SELECT 1 FROM dbo.tbl_ec_order_item_components c WHERE c.orderItemId = i.id)
              AND NOT EXISTS (SELECT 1 FROM dbo.tbl_ec_order_item_components c WHERE c.orderItemId = i.id AND c.productId NOT IN (SELECT id FROM brandProducts))))
        ORDER BY r.id ASC
      `;
      if (brandReviews && !brandReviews.length) break;
      const batch = await getDb().review.findMany({ where: { orderItem: {
        order: { storefrontId, userId, status: 'COMPLETED', erpLink: { is: { lines: { some: {} } } } },
      }, ...(brandReviews ? { id: { in: brandReviews.map(row => row.id) } } : {}) },
      include: { orderItem: { include: purchaseInclude } }, orderBy: { id: 'asc' }, take: 200,
      ...(!brandReviews && cursor ? { where: { id: { gt: cursor }, orderItem: { order: { storefrontId, userId, status: 'COMPLETED', erpLink: { is: { lines: { some: {} } } } } } } } : {}) });
      for (const review of batch) {
        const product: ProductProfile = purchasedReviewProfile(review.orderItem);
        totalStars += review.stars; reviewCount++;
        for (const key of dimensions) sums[key] += product[key] * review.stars;
        for (const { flavour, score } of product.flavours) flavours[flavour.name] = (flavours[flavour.name] ?? 0) + score * review.stars;
      }
      if (batch.length < 200) break;
      cursor = batch[batch.length - 1].id;
    }
    if (!reviewCount) return { reviewCount: 0, totalStars: 0, profile: null };
    return { reviewCount, totalStars, profile: {
      ...Object.fromEntries(dimensions.map(key => [key, sums[key] / totalStars])) as Record<typeof dimensions[number], number>,
      flavours: Object.fromEntries(Object.entries(flavours).map(([name, sum]) => [name, sum / totalStars])),
    } };
  });
}
