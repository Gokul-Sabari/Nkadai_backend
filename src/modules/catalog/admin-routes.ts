import { masterQuery, masterProduct, readMasterProducts } from './erp-products.js';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db.js';
import { requireAdmin } from '../../platform/http.js';
import { catalogCache } from '../../platform/cache.js';
import { id, productInput, listingInput, comboInput, storefrontInput } from './contracts.js';
import { upsertCombo, upsertProduct, upsertStorefront } from './admin-service.js';
import { invalidateProfiles } from '../profiles/service.js';
import { AppError } from '../../platform/errors.js';
import { nextCursor, pageQuery } from '../../platform/pagination.js';

export const adminRoutes = Router();
adminRoutes.use(requireAdmin);
adminRoutes.post('/storefronts', async (req, res) => { res.status(201).json(await upsertStorefront(storefrontInput.parse(req.body))); });
adminRoutes.put('/products', async (req, res) => { res.json(await upsertProduct(productInput.parse(req.body))); });
adminRoutes.patch('/products/:id/description', async (req, res) => {
  const productId = id.parse(req.params.id);
  const input = z.object({ description: z.string().trim().max(4000).nullable() }).strict().parse(req.body);
  const result = await getDb().product.updateMany({ where: { id: productId }, data: input });
  if (!result.count) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product profile was not found');
  catalogCache.clear();
  res.json({ id: productId, ...input });
});
adminRoutes.get('/erp/products', async (req, res) => {
  const { limit, cursor, brandId, packId, posBrandId } = masterQuery.parse(req.query);
  const rows = await readMasterProducts(limit + 1, cursor, brandId, undefined, packId, posBrandId);
  res.json({ items: rows.slice(0, limit).map(masterProduct),
    nextCursor: rows.length > limit ? rows[limit - 1].legacyProductId.toString() : null });
});
adminRoutes.get('/orders', async (req, res) => {
  const storefrontId = id.parse(req.query.storefrontId);
  const userId = id.optional().parse(req.query.userId);
  const status = z.enum(['ERP_PENDING', 'PLACED', 'COMPLETED', 'CANCELLED']).optional().parse(req.query.status);
  const { page, limit, cursor } = pageQuery.parse(req.query);
  const rows = await getDb().order.findMany({ where: { storefrontId, ...(userId ? { userId } : {}), ...(status ? { status } : {}),
    ...(cursor ? { OR: [{ createdAt: { lt: new Date(cursor.createdAt) } }, { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } }] } : {}),
  }, skip: (page - 1) * limit, take: limit + 1, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { items: true } });
  res.json({ items: rows.slice(0, limit), nextPage: !cursor && rows.length > limit ? page + 1 : null,
    nextCursor: rows.length > limit ? nextCursor(rows[limit - 1]) : null });
});
adminRoutes.get('/orders/:id', async (req, res) => {
  const orderId = id.parse(req.params.id);
  const storefrontId = id.parse(req.query.storefrontId);
  const order = await getDb().order.findFirst({ where: { id: orderId, storefrontId }, include: {
    items: { include: { review: true, components: true } }, erpLink: { include: { lines: true } },
  } });
  if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order was not found');
  res.json({ ...order, erpLink: order.erpLink ? { ...order.erpLink, legacyPreOrderId: order.erpLink.legacyPreOrderId.toString() } : null });
});
adminRoutes.put('/storefronts/:storefrontId/products/:productId', async (req, res) => {
  const storefrontId = id.parse(req.params.storefrontId), productId = id.parse(req.params.productId);
  const data = listingInput.parse(req.body);
  res.json(await getDb().storefrontProduct.upsert({ where: { storefrontId_productId: { storefrontId, productId } },
    create: { ...data, storefrontId, productId }, update: data }));
  catalogCache.clear();
});
adminRoutes.put('/storefronts/:storefrontId/combos', async (req, res) => { res.json(await upsertCombo(id.parse(req.params.storefrontId), comboInput.parse(req.body))); });
adminRoutes.put('/storefronts/:storefrontId/domains', async (req, res) => {
  const storefrontId = id.parse(req.params.storefrontId);
  const input = z.object({ hostname: z.string().toLowerCase().regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/),
    isActive: z.boolean(), ownershipVerified: z.boolean(),
  }).strict().refine(v => !v.isActive || v.ownershipVerified, 'Verify domain ownership before activation').parse(req.body);
  // An explicit administrative attestation after DNS/hosting ownership checks.
  const current = await getDb().storefrontDomain.findUnique({ where: { hostname: input.hostname } });
  if (current && current.storefrontId !== storefrontId) { res.status(409).json({ error: 'Domain belongs to another storefront' }); return; }
  const data = { storefrontId, hostname: input.hostname, isActive: input.isActive, verifiedAt: input.ownershipVerified ? new Date() : null };
  if (current) {
    res.json(await getDb().storefrontDomain.update({ where: { id: current.id }, data: { isActive: data.isActive, verifiedAt: data.verifiedAt } }));
  } else {
    res.status(201).json(await getDb().storefrontDomain.create({ data }));
  }
});
adminRoutes.get('/outbox', async (req, res) => {
  const state = z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'DEAD']).default('DEAD').parse(req.query.state);
  const rows = await getDb().outboxTask.findMany({ where: { state }, take: 100, orderBy: { createdAt: 'desc' },
    select: { id: true, aggregateId: true, state: true, attempts: true, availableAt: true, lastErrorCode: true } });
  res.json(rows);
});
adminRoutes.post('/outbox/:id/retry', async (req, res) => {
  const result = await getDb().outboxTask.updateMany({ where: { id: id.parse(req.params.id), state: 'DEAD' },
    data: { state: 'PENDING', attempts: 0, availableAt: new Date(), lastErrorCode: null } });
  res.status(result.count ? 202 : 404).json({ retried: result.count === 1 });
});

adminRoutes.patch('/orders/:id/status', async (req, res) => {
  const orderId = id.parse(req.params.id);
  const input = z.object({ status: z.enum(['COMPLETED', 'CANCELLED']), erpStatusConfirmed: z.literal(true) }).strict().parse(req.body);
  const result = await getDb().$transaction(async tx => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { erpLink: { include: { lines: true } }, items: { include: { components: true } } } });
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Order was not found');
    if (order.status === input.status) return { id: order.id, status: order.status };
    if (order.status !== 'PLACED' || !order.erpLink) throw new AppError(409, 'ORDER_STATE_INVALID', 'Only ERP-linked placed orders can be marked completed or cancelled');
    const expected = order.items.flatMap(item => item.comboId ? item.components.map(c => `${item.id}:${c.id}`) : [`${item.id}:null`]);
    const actual = order.erpLink.lines.map(line => `${line.orderItemId}:${line.componentId}`);
    if (!expected.length || actual.length !== expected.length || new Set(actual).size !== actual.length || expected.some(key => !actual.includes(key))) {
      throw new AppError(409, 'ERP_MAPPING_INCOMPLETE', 'Reconcile every ERP stock line before changing order status');
    }
    const changed = await tx.order.updateMany({ where: { id: orderId, status: 'PLACED' }, data: { status: input.status } });
    if (!changed.count) throw new AppError(409, 'ORDER_CHANGED', 'Order changed concurrently');
    return { id: orderId, status: input.status };
  });
  invalidateProfiles();
  res.json(result);
});
