import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../../platform/http.js';
import { AppError } from '../../platform/errors.js';
import { getDb } from '../../db.js';
import { graphql, shopifyConfig } from './client.js';
import { children, pageSelection, resources } from './resources.js';
import { backfillPage, connectionInfo, registerWebhooks } from './operations.js';
import { enqueueOrder } from './webhooks.js';

export const shopifyRoutes = Router();
shopifyRoutes.use(requireAdmin);
const page = z.object({ first: z.coerce.number().int().min(1).max(100).default(25),
  after: z.string().min(1).max(2048).optional(), query: z.string().max(1000).optional() }).strict();
export function resourceId(value: unknown, type: string) {
  const id = z.string().max(150).parse(value);
  if (/^\d+$/.test(id)) return `gid://shopify/${type}/${id}`;
  if (!new RegExp(`^gid://shopify/${type}/\\d+$`).test(id)) throw new AppError(400, 'INVALID_SHOPIFY_ID', `Expected a numeric ${type} ID or its Shopify GID`);
  return id;
}
shopifyRoutes.get('/connection', async (_req, res) => { res.json(await connectionInfo()); });
shopifyRoutes.get('/shop', async (_req, res) => {
  res.json((await graphql<{ shop: unknown }>(`{ shop { id name myshopifyDomain email contactEmail currencyCode
    timezoneAbbreviation ianaTimezone primaryDomain { url host } plan { displayName } } }`)).shop);
});
for (const resource of resources) {
  shopifyRoutes.get(`/${resource.path}`, async (req, res) => {
    const input = page.parse(req.query);
    if (!resource.search && input.query !== undefined) throw new AppError(400, 'SEARCH_NOT_SUPPORTED', 'This resource does not support a search query');
    const search = resource.search ? ',query:$query' : '';
    const result = await graphql<Record<string, unknown>>(`query($first:Int!,$after:String${resource.search ? ',$query:String' : ''}) {
      ${resource.root}(first:$first,after:$after${search}) { nodes { ${resource.fields} } ${pageSelection} }
    }`, input);
    res.json(result[resource.root]);
  });
  shopifyRoutes.get(`/${resource.path}/:id`, async (req, res) => {
    const id = resourceId(req.params.id, resource.type);
    const result = await graphql<Record<string, unknown>>(`query($id:ID!) { ${resource.singular}(id:$id) { ${resource.fields} } }`, { id });
    if (!result[resource.singular]) throw new AppError(404, 'SHOPIFY_NOT_FOUND', 'Shopify resource was not found or is inaccessible');
    res.json(result[resource.singular]);
  });
}
for (const child of children) {
  shopifyRoutes.get(`/${child.parent}/:id/${child.path}`, async (req, res) => {
    const input = page.omit({ query: true }).parse(req.query);
    const id = resourceId(req.params.id, child.type);
    const result = await graphql<Record<string, Record<string, unknown> | null>>(`query($id:ID!,$first:Int!,$after:String) {
      ${child.root}(id:$id) { ${child.field}(first:$first,after:$after) { nodes { ${child.fields} } ${pageSelection} } }
    }`, { id, ...input });
    if (!result[child.root]) throw new AppError(404, 'SHOPIFY_NOT_FOUND', 'Shopify resource was not found or is inaccessible');
    res.json(result[child.root]![child.field]);
  });
}
shopifyRoutes.get('/webhooks', async (req, res) => {
  const input = page.omit({ query: true }).parse(req.query);
  const result = await graphql<{ webhookSubscriptions: unknown }>(`query($first:Int!,$after:String) {
    webhookSubscriptions(first:$first,after:$after) { nodes { id topic uri format } ${pageSelection} }
  }`, input);
  res.json(result.webhookSubscriptions);
});
shopifyRoutes.post('/webhooks/register', async (_req, res) => { res.json(await registerWebhooks()); });
shopifyRoutes.get('/sync/status', async (_req, res) => {
  const shop = shopifyConfig().SHOPIFY_SHOP;
  res.json({ shop, states: await getDb().shopifyOrderSync.groupBy({ by: ['state'], where: { shop }, _count: true }) });
});
shopifyRoutes.get('/sync/orders/:id', async (req, res) => {
  const orderId = resourceId(req.params.id, 'Order');
  const row = await getDb().shopifyOrderSync.findUnique({
    where: { shop_orderId: { shop: shopifyConfig().SHOPIFY_SHOP, orderId } },
    select: { shop: true, orderId: true, state: true, revision: true, attempts: true, availableAt: true,
      lastError: true, syncedAt: true },
  });
  if (!row) throw new AppError(404, 'SYNC_NOT_FOUND', 'Order has not been queued');
  res.json(row);
});
shopifyRoutes.post('/sync/orders/:id', async (req, res) => {
  const orderId = resourceId(req.params.id, 'Order');
  // Verify it belongs to this shop before creating queue work.
  const result = await graphql<{ order: { id: string } | null }>('query($id:ID!) { order(id:$id) { id } }', { id: orderId });
  if (!result.order) throw new AppError(404, 'SHOPIFY_NOT_FOUND', 'Order was not found or is inaccessible');
  await enqueueOrder(orderId); res.status(202).json({ orderId, state: 'PENDING' });
});
shopifyRoutes.post('/sync/backfill', async (req, res) => {
  const input = page.omit({ query: true }).parse(req.body ?? {});
  res.status(202).json(await backfillPage(input.first, input.after));
});
shopifyRoutes.post('/sync/retry-dead', async (_req, res) => {
  const result = await getDb().shopifyOrderSync.updateMany({ where: { shop: shopifyConfig().SHOPIFY_SHOP, state: 'DEAD' },
    data: { state: 'PENDING', attempts: 0, availableAt: new Date(), revision: { increment: 1 } } });
  res.status(202).json({ requeued: result.count });
});
shopifyRoutes.use((error: unknown, _req: import('express').Request, _res: import('express').Response, next: import('express').NextFunction) => {
  if (error instanceof Error && /^SHOPIFY_[A-Z_0-9]+$/.test(error.message) && !(error instanceof AppError)) {
    next(new AppError(502, error.message, 'Shopify connection failed. Check the backend credentials, installation, API version and granted scopes.')); return;
  }
  next(error);
});
