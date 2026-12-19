import { Router } from 'express';
import { getDb } from '../../db.js';
import { authenticate } from '../../auth.js';
import { loadCustomerProfile } from '../profiles/service.js';
import { nextCursor, pageQuery } from '../../platform/pagination.js';
import { listCustomerOrders } from '../orders/customer-orders.js';
export const accountRoutes = Router();
accountRoutes.get('/me', async (req, res) => {
  const session = await authenticate(req, res);
  if (!session) return;
  const user = await getDb().user.findUnique({ where: { id: session.userId }, select: { id: true, name: true, phoneE164: true, phoneVerifiedAt: true } });
  res.json({ user, storefrontId: session.storefrontId });
});

accountRoutes.get('/me/profile', async (req, res) => {
  const session = await authenticate(req, res);
  if (!session) return;
  res.json(await loadCustomerProfile(session.storefrontId, session.userId));
});

for (const resource of ['orders', 'creations'] as const) {
  accountRoutes.get(`/me/${resource}`, async (req, res) => {
    const { page, limit, cursor } = pageQuery.parse(req.query);
    const session = await authenticate(req, res);
    if (!session) return;
    if (resource === 'orders') {
      res.json(await listCustomerOrders(session.userId, { page, limit, cursor }));
      return;
    }
    const where = { storefrontId: session.storefrontId, userId: session.userId,
      ...(cursor ? { OR: [{ createdAt: { lt: new Date(cursor.createdAt) } }, { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } }] } : {}),
    };
    const pagination = { skip: (page - 1) * limit, take: limit + 1, orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }] };
    const rows = await getDb().fusion.findMany({ where, ...pagination, include: { items: true } });
    res.json({ items: rows.slice(0, limit), nextPage: !cursor && rows.length > limit ? page + 1 : null,
      nextCursor: rows.length > limit ? nextCursor(rows[limit - 1]) : null });
  });
}
