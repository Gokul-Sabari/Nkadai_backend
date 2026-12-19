import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db.js';
import { authenticate } from '../../auth.js';
import { invalidateProfiles } from '../profiles/service.js';
import { erpId } from '../catalog/erp-products.js';
import { saveDeliveryReview } from './delivery-reviews.js';
const id = z.string().min(1).max(100);
const scopeInput = z.object({ storefrontId: id });
export const reviewRoutes = Router();
for (const method of ['post', 'put'] as const) {
  reviewRoutes[method]('/me/delivery-items/:stockId/review', async (req, res) => {
    const session = await authenticate(req, res);
    if (!session) return;
    const stockId = erpId.parse(req.params.stockId);
    const data = z.object({ stars: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).optional() }).strict().parse(req.body);
    res.json(await saveDeliveryReview(session.storefrontId, session.userId, stockId, data));
  });
}
reviewRoutes.put('/order-items/:orderItemId/review', async (req, res) => {
  const orderItemId = id.parse(req.params.orderItemId);
  const data = z.object({ stars: z.number().int().min(1).max(5), comment: z.string().max(2000).optional() }).strict().parse(req.body);
  const { storefrontId, userId } = scopeInput.extend({ userId: id }).parse(req.query);
  const session = await authenticate(req, res);
  if (!session) return;
  if (session.userId !== userId || session.storefrontId !== storefrontId) { res.status(403).json({ error: 'Account scope mismatch' }); return; }
  const item = await getDb().orderItem.findFirst({ where: { id: orderItemId, storefrontId, order: { userId, status: 'COMPLETED', erpLink: { is: { lines: { some: {} } } } } } });
  if (!item) { res.status(404).json({ error: 'Completed purchased item not found in storefront' }); return; }
  const review = await getDb().review.upsert({ where: { orderItemId }, create: { orderItemId, ...data }, update: data });
  invalidateProfiles();
  res.json(review);
});

