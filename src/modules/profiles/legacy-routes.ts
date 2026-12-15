import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db.js';
import { authenticate } from '../../auth.js';
import { loadCustomerProfile } from '../profiles/service.js';
const id = z.string().min(1).max(100);
const scopeInput = z.object({ storefrontId: id });
export const legacyProfileRoutes = Router();
legacyProfileRoutes.get('/users/:userId/profile', async (req, res) => {
  const userId = id.parse(req.params.userId);
  const { storefrontId } = scopeInput.parse(req.query);
  const session = await authenticate(req, res);
  if (!session) return;
  if (session.userId !== userId || session.storefrontId !== storefrontId) { res.status(403).json({ error: 'Account scope mismatch' }); return; }
  const member = await getDb().storefrontCustomer.findUnique({ where: { storefrontId_userId: { storefrontId, userId } } });
  if (!member?.isActive) { res.status(404).json({ error: 'Customer not found in storefront' }); return; }
  res.json(await loadCustomerProfile(storefrontId, userId));
});

