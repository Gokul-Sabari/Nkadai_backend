import { z } from 'zod';
import { graphql, shopifyConfig } from './client.js';
import { enqueueOrder, topics } from './webhooks.js';
import { AppError } from '../../platform/errors.js';

export async function connectionInfo() {
  return graphql<{ shop: { id: string; name: string; myshopifyDomain: string }; currentAppInstallation: { accessScopes: { handle: string }[] } }>(
    '{ shop { id name myshopifyDomain } currentAppInstallation { accessScopes { handle } } }');
}

export async function backfillPage(first: number, after?: string) {
  const info = await connectionInfo();
  const scopes = new Set(info.currentAppInstallation.accessScopes.map(item => item.handle));
  if (!scopes.has('read_all_orders') || (!scopes.has('read_orders') && !scopes.has('write_orders'))) {
    throw new AppError(403, 'SHOPIFY_HISTORICAL_SCOPES_MISSING', 'Historical backfill requires read_all_orders and read_orders or write_orders');
  }
  const data = await graphql<{ orders: { nodes: { id: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }>(
    `query($first:Int!,$after:String) { orders(first:$first,after:$after,sortKey:ID,query:"status:any") {
      nodes { id } pageInfo { hasNextPage endCursor }
    } }`, { first, after });
  for (const order of data.orders.nodes) await enqueueOrder(order.id);
  return { queued: data.orders.nodes.length, ...data.orders.pageInfo,
    delivery: 'Queued only; ERP delivery requires the running Shopify worker.' };
}

export async function registerWebhooks() {
  const uri = z.url().refine(value => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/webhooks/shopify/orders';
  }).parse(process.env.SHOPIFY_WEBHOOK_URL);
  const existing: { topic: string; uri: string }[] = [];
  let after: string | null = null;
  do {
    const result: { webhookSubscriptions: { nodes: { topic: string; uri: string }[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await graphql(`query($after:String) {
      webhookSubscriptions(first:100,after:$after) { nodes { topic uri } pageInfo { hasNextPage endCursor } }
    }`, { after });
    existing.push(...result.webhookSubscriptions.nodes);
    if (result.webhookSubscriptions.pageInfo.hasNextPage && !result.webhookSubscriptions.pageInfo.endCursor) throw new Error('SHOPIFY_CURSOR_MISSING');
    after = result.webhookSubscriptions.pageInfo.hasNextPage ? result.webhookSubscriptions.pageInfo.endCursor : null;
  } while (after);
  const subscriptions = [];
  for (const name of topics) {
    const topic = name.toUpperCase().replace('/', '_');
    if (existing.some(item => item.topic === topic && item.uri === uri)) {
      subscriptions.push({ topic: name, uri, status: 'EXISTS' }); continue;
    }
    const result = await graphql<{ webhookSubscriptionCreate: { webhookSubscription: { id: string } | null; userErrors: unknown[] } }>(
      `mutation($topic:WebhookSubscriptionTopic!,$input:WebhookSubscriptionInput!) {
        webhookSubscriptionCreate(topic:$topic,webhookSubscription:$input) { webhookSubscription { id } userErrors { field message } }
      }`, { topic, input: { uri, format: 'JSON' } });
    if (result.webhookSubscriptionCreate.userErrors.length || !result.webhookSubscriptionCreate.webhookSubscription) {
      throw new AppError(502, 'SHOPIFY_REGISTRATION_FAILED', `Webhook registration failed for ${name}; already registered topics are preserved. Retry is safe.`);
    }
    subscriptions.push({ topic: name, uri, status: 'CREATED' });
  }
  return { shop: shopifyConfig().SHOPIFY_SHOP, subscriptions };
}
