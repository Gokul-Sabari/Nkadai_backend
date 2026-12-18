import { z } from 'zod';
import { accessToken, graphql } from '../src/modules/shopify/client.js';
import { enqueueOrder, topics } from '../src/modules/shopify/webhooks.js';
import { disconnectDb, getDb } from '../src/db.js';

const command = process.argv[2];
try {
  if (command === 'check') {
    await accessToken();
    const data = await graphql<{ shop: { myshopifyDomain: string }; currentAppInstallation: { accessScopes: { handle: string }[] } }>(
      '{ shop { myshopifyDomain } currentAppInstallation { accessScopes { handle } } }');
    console.log(JSON.stringify(data)); // Only shop and scope metadata; never token or secret.
    const granted = new Set(data.currentAppInstallation.accessScopes.map(scope => scope.handle));
    if (!granted.has('read_all_orders') || (!granted.has('read_orders') && !granted.has('write_orders'))) {
      throw new Error('Historical order scopes are missing');
    }
  } else if (command === 'register') {
    const uri = z.url().refine(value => {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/webhooks/shopify/orders';
    }).parse(process.env.SHOPIFY_WEBHOOK_URL);
    const existing: { topic: string; uri: string }[] = [];
    let after: string | null = null;
    do {
      const data: { webhookSubscriptions: { nodes: { topic: string; uri: string }[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await graphql(`query($after:String) {
        webhookSubscriptions(first:100,after:$after) { nodes { topic uri } pageInfo { hasNextPage endCursor } }
      }`, { after });
      existing.push(...data.webhookSubscriptions.nodes);
      after = data.webhookSubscriptions.pageInfo.hasNextPage ? data.webhookSubscriptions.pageInfo.endCursor : null;
    } while (after);
    for (const name of topics) {
      const topic = name.toUpperCase().replace('/', '_');
      if (existing.some(item => item.topic === topic && item.uri === uri)) { console.log(`${name}: already registered`); continue; }
      const result = await graphql<{ webhookSubscriptionCreate: { webhookSubscription: { id: string } | null;
        userErrors: { message: string }[] } }>(`mutation($topic:WebhookSubscriptionTopic!,$input:WebhookSubscriptionInput!) {
        webhookSubscriptionCreate(topic:$topic,webhookSubscription:$input) {
          webhookSubscription { id } userErrors { message }
        }
      }`, { topic, input: { uri, format: 'JSON' } });
      if (result.webhookSubscriptionCreate.userErrors.length || !result.webhookSubscriptionCreate.webhookSubscription) {
        throw new Error(`Registration failed for ${name}`);
      }
      console.log(`${name}: registered`);
    }
  } else if (command === 'backfill') {
    const scopes = await graphql<{ currentAppInstallation: { accessScopes: { handle: string }[] } }>(
      '{ currentAppInstallation { accessScopes { handle } } }');
    const granted = new Set(scopes.currentAppInstallation.accessScopes.map(scope => scope.handle));
    if (!granted.has('read_all_orders') || (!granted.has('read_orders') && !granted.has('write_orders'))) {
      throw new Error('SHOPIFY_HISTORICAL_SCOPES_MISSING');
    }
    // Stable ID ordering; rerunning is safe, and all pages include closed/cancelled orders.
    let after: string | null = null;
    let count = 0;
    do {
      const data: { orders: { nodes: { id: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } =
        await graphql(`query($after:String) { orders(first:100,after:$after,sortKey:ID,query:"status:any") {
          nodes { id } pageInfo { hasNextPage endCursor }
        } }`, { after });
      for (const order of data.orders.nodes) { await enqueueOrder(order.id); count++; }
      console.log(`Queued ${count} orders`);
      if (data.orders.pageInfo.hasNextPage && !data.orders.pageInfo.endCursor) throw new Error('SHOPIFY_CURSOR_MISSING');
      after = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null;
    } while (after);
    console.log('Backfill queued; run shopify:worker to deliver to ERP.');
  } else if (command === 'status') {
    console.log(await getDb().shopifyOrderSync.groupBy({ by: ['state'], _count: true }));
  } else if (command === 'retry-dead') {
    const shop = z.string().regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/).parse(process.env.SHOPIFY_SHOP);
    console.log(await getDb().shopifyOrderSync.updateMany({ where: { shop, state: 'DEAD' },
      data: { state: 'PENDING', attempts: 0, availableAt: new Date() } }));
  } else throw new Error('Use check, register, backfill, status, or retry-dead');
} catch (error) {
  const message = error instanceof Error ? error.message : '';
  const code = /^SHOPIFY_[A-Z_0-9]+$/.test(message) ? message :
    error && typeof error === 'object' && 'cause' in error && error.cause &&
    typeof error.cause === 'object' && 'code' in error.cause ? String(error.cause.code).replace(/[^A-Z_0-9]/g, '').slice(0, 60) : 'CONFIGURATION_OR_ACCESS';
  console.error(`Shopify ${command || 'command'} failed (${code}). No credentials were logged.`);
  process.exitCode = 1;
} finally { await disconnectDb(); }
