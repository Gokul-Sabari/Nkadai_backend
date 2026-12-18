import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../../db.js';
import { graphql, shopifyConfig } from './client.js';

type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
type Snapshot = { id: string; updatedAt: string; lineItems: Page<Record<string, unknown>> } & Record<string, unknown>;
const fields = `id name createdAt updatedAt cancelledAt cancelReason currencyCode
  displayFinancialStatus displayFulfillmentStatus email phone note
  customer { id email firstName lastName }
  shippingAddress { name address1 address2 city province zip countryCodeV2 phone }
  billingAddress { name address1 address2 city province zip countryCodeV2 phone }
  currentTotalPriceSet { shopMoney { amount currencyCode } }
  currentSubtotalPriceSet { shopMoney { amount currencyCode } }
  currentTotalTaxSet { shopMoney { amount currencyCode } }
  totalShippingPriceSet { shopMoney { amount currencyCode } }
  currentTotalDiscountsSet { shopMoney { amount currencyCode } }`;
const lineFields = `id name sku quantity currentQuantity variant { id } product { id }
  originalUnitPriceSet { shopMoney { amount currencyCode } }
  discountedTotalSet { shopMoney { amount currencyCode } }
  taxLines { title rate priceSet { shopMoney { amount currencyCode } } }`;

export async function orderSnapshot(id: string): Promise<Snapshot> {
  // If an order changes while paginating, discard the mixed snapshot and retry later.
  const data = await graphql<{ order: Snapshot | null }>(`query($id:ID!) { order(id:$id) {
    ${fields} lineItems(first:100) { nodes { ${lineFields} } pageInfo { hasNextPage endCursor } }
  } }`, { id });
  if (!data.order) throw new Error('SHOPIFY_ORDER_NOT_ACCESSIBLE');
  const order = data.order;
  let page = order.lineItems;
  const lines = [...page.nodes];
  while (page.pageInfo.hasNextPage) {
    if (!page.pageInfo.endCursor) throw new Error('SHOPIFY_CURSOR_MISSING');
    const next = await graphql<{ order: { updatedAt: string; lineItems: Page<Record<string, unknown>> } | null }>(
      `query($id:ID!,$after:String) { order(id:$id) { updatedAt
        lineItems(first:100,after:$after) { nodes { ${lineFields} } pageInfo { hasNextPage endCursor } }
      } }`, { id, after: page.pageInfo.endCursor });
    if (!next.order || next.order.updatedAt !== order.updatedAt) throw new Error('SHOPIFY_ORDER_CHANGED');
    page = next.order.lineItems; lines.push(...page.nodes);
  }
  if (lines.length !== new Set(lines.map(line => line.id)).size) throw new Error('SHOPIFY_DUPLICATE_LINES');
  order.lineItems = { nodes: lines, pageInfo: { hasNextPage: false, endCursor: null } };
  return order;
}

export function erpSyncConfig() {
  return z.object({ SHOPIFY_ERP_UPSERT_URL: z.url().refine(value => new URL(value).protocol === 'https:'),
    SHOPIFY_ERP_TOKEN: z.string().min(1) }).parse(process.env);
}

export async function processShopifyOrder() {
  const c = erpSyncConfig();
  const db = getDb();
  const now = new Date();
  const eligible = { shop: shopifyConfig().SHOPIFY_SHOP, state: 'PENDING', availableAt: { lte: now },
    OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: now } }] };
  const task = await db.shopifyOrderSync.findFirst({ where: eligible, orderBy: { availableAt: 'asc' } });
  if (!task) return false;
  const key = { shop: task.shop, orderId: task.orderId };
  const leaseToken = randomUUID();
  const claimed = await db.shopifyOrderSync.updateMany({ where: { ...eligible, ...key, revision: task.revision },
    data: { leaseToken, leaseExpiresAt: new Date(Date.now() + 300000) } });
  if (!claimed.count) return true;
  try {
    const order = await orderSnapshot(task.orderId);
    // Fenced lease: a slow Shopify fetch must not send after another worker takes ownership.
    const owned = await db.shopifyOrderSync.updateMany({ where: { ...key, leaseToken, leaseExpiresAt: { gt: new Date() } },
      data: { leaseExpiresAt: new Date(Date.now() + 60000) } });
    if (!owned.count) throw new Error('SHOPIFY_LEASE_LOST');
    const response = await fetch(c.SHOPIFY_ERP_UPSERT_URL, { method: 'POST', headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${c.SHOPIFY_ERP_TOKEN}`,
      'Idempotency-Key': `shopify:${task.shop}:${task.orderId.split('/').at(-1)}:${order.updatedAt}`,
    }, body: JSON.stringify({ source: 'shopify', storefront: 'nkadai', shop: task.shop,
      orderId: task.orderId, sourceUpdatedAt: order.updatedAt, order }),
    signal: AbortSignal.timeout(20000), redirect: 'error' });
    if (!response.ok) { await response.body?.cancel(); throw new Error(`SHOPIFY_ERP_HTTP_${response.status}`); }
    const receipt = z.object({ orderId: z.literal(task.orderId), persisted: z.literal(true) }).parse(await response.json());
    void receipt;
    // A newer webhook increments revision. Only the processed revision can be marked synced.
    await db.shopifyOrderSync.updateMany({ where: { ...key, leaseToken, revision: task.revision }, data: {
      state: 'SYNCED', snapshotJson: JSON.stringify(order), syncedAt: new Date(), lastError: null, attempts: 0,
    } });
  } catch {
    const attempts = task.attempts + 1;
    await db.shopifyOrderSync.updateMany({ where: { ...key, leaseToken, revision: task.revision }, data: {
      attempts, state: attempts >= 12 ? 'DEAD' : 'PENDING', lastError: 'SHOPIFY_SYNC_FAILED',
      availableAt: new Date(Date.now() + Math.min(3600000, 2000 * 2 ** attempts)),
    } });
  } finally {
    await db.shopifyOrderSync.updateMany({ where: { ...key, leaseToken }, data: { leaseToken: null, leaseExpiresAt: null } });
  }
  return true;
}
