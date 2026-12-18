import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../auth.js';
import { getDb } from '../../db.js';
import { selection } from './contracts.js';
import { createQuote, submitOrder } from './service.js';

export const orderRoutes = Router();
orderRoutes.post('/checkout/quotes', async (req, res) => {
  const input = selection.parse(req.body);
  const session = await authenticate(req, res);
  if (!session) return;
  res.status(201).json(await createQuote(session.storefrontId, session.userId, input));
});
orderRoutes.post('/me/orders', async (req, res) => {
  const input = z.object({ quoteId: z.string().min(1).max(100), shippingAddress: z.string().trim().min(10).max(2000) }).strict().parse(req.body);
  const requestKey = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/).parse(req.get('Idempotency-Key'));
  const session = await authenticate(req, res);
  if (!session) return;
  const result = await submitOrder(session.storefrontId, session.userId, requestKey, input);
  res.status(result.replayed ? 200 : 202).json({ ...result, message: 'Order request saved. Placement awaits ERP confirmation; no payment has been collected.' });
});
orderRoutes.get('/me/orders/:id', async (req, res) => {
  const id = z.string().min(1).max(100).parse(req.params.id);
  const session = await authenticate(req, res);
  if (!session) return;
  const order = await getDb().order.findFirst({ where: { id, storefrontId: session.storefrontId, userId: session.userId },
    include: { items: { include: { review: true, components: { select: { productName: true, quantity: true, gramsPerUnit: true } } } } } });
  if (!order) { res.status(404).json({ error: 'Order not found' }); return; }
  res.json(order);
});
