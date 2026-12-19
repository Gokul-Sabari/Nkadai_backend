import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router, raw } from 'express';
import { getDb } from '../../db.js';
import { shopifyConfig } from './client.js';
import { errorCode } from '../../platform/errors.js';

export const topics = ['orders/create', 'orders/updated', 'orders/cancelled', 'orders/paid'];
export function validHmac(body: Buffer, signature: string, secret: string) {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  const actual = Buffer.from(signature, 'base64');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function enqueueOrder(orderId: string) {
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)) throw new Error('INVALID_SHOPIFY_ORDER_ID');
  const shop = shopifyConfig().SHOPIFY_SHOP;
  const db = getDb();
  const where = { shop_orderId: { shop, orderId } };
  // Duplicate events coalesce into one row; no customer data is retained in the webhook handler.
  const update = () => db.shopifyOrderSync.update({ where, data: { revision: { increment: 1 },
    state: 'PENDING', attempts: 0, availableAt: new Date() } });
  try {
    await db.shopifyOrderSync.upsert({ where, create: { shop, orderId }, update: {
      revision: { increment: 1 }, state: 'PENDING', attempts: 0, availableAt: new Date(),
    } });
  } catch (error) { if (errorCode(error) !== 'P2002') throw error; await update(); }
}

export const shopifyWebhooks = Router();
shopifyWebhooks.post('/orders', raw({ type: 'application/json', limit: '5mb', inflate: false }), async (req, res) => {
  const c = shopifyConfig();
  if (!Buffer.isBuffer(req.body) || !validHmac(req.body, req.get('X-Shopify-Hmac-Sha256') || '', c.SHOPIFY_CLIENT_SECRET)) {
    res.sendStatus(401); return;
  }
  if (req.get('X-Shopify-Shop-Domain') !== c.SHOPIFY_SHOP || !topics.includes(req.get('X-Shopify-Topic') || '')) {
    res.sendStatus(400); return;
  }
  let orderId: unknown;
  try { orderId = (JSON.parse(req.body.toString('utf8')) as { admin_graphql_api_id?: unknown }).admin_graphql_api_id; }
  catch { res.sendStatus(400); return; }
  if (typeof orderId !== 'string' || !/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)) { res.sendStatus(400); return; }
  await enqueueOrder(orderId);
  res.sendStatus(200); // Acknowledge only after durable commit; failures trigger Shopify retries.
});
