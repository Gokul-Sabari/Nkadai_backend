import { children, resources } from './resources.js';

const prefix = '/api/admin/shopify';
const security = [{ shopifyAdmin: [] }];
const object = { type: 'object', additionalProperties: true };
const json = (description: string, schema: object = object) => ({ description, content: { 'application/json': { schema } } });
const errors = {
  '400': json('Invalid ID, pagination, search or request body'), '401': json('Backend administrator bearer token required'),
  '403': json('Missing Shopify scope or protected customer data approval'), '404': json('Resource not found or inaccessible'),
  '502': json('Shopify authentication or API request failed'), '503': json('Administration is disabled or a dependency is unavailable'),
  '500': json('Backend configuration, Shopify connection or persistence failure'),
};
const pagination = [
  { name: 'first', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 }, description: 'Maximum results on this page.' },
  { name: 'after', in: 'query', schema: { type: 'string', maxLength: 2048 }, description: 'Pass the previous response pageInfo.endCursor to fetch the next page.' },
];
const connection = { type: 'object', required: ['nodes', 'pageInfo'], properties: {
  nodes: { type: 'array', items: object }, pageInfo: { type: 'object', properties: {
    hasNextPage: { type: 'boolean' }, hasPreviousPage: { type: 'boolean' },
    startCursor: { type: 'string', nullable: true }, endCursor: { type: 'string', nullable: true },
  } },
} };
const id = (type: string) => ({ name: 'id', in: 'path', required: true,
  description: `Numeric Shopify ${type} ID, or URL-encoded gid://shopify/${type}/123. Use the Shopify ID, not an ERP ID.`,
  schema: { type: 'string', example: '1234567890', maxLength: 150 } });
const tag = (parent: string) => ['products', 'variants', 'collections'].includes(parent) ? 'Shopify catalogue' :
  parent === 'customers' ? 'Shopify customers' : parent === 'orders' ? 'Shopify orders' : 'Shopify inventory';
const details: Record<string, string> = {
  products: 'Title, HTML description, vendor, product type, status, tags, option values, featured image, price range, SEO and timestamps. Use the separate variants, images, media and metafields endpoints for paginated related details.',
  variants: 'SKU, barcode, price, compare-at price, quantity, inventory policy, tax flag, selected options, image, parent product and inventory item ID.',
  collections: 'Title, handle, description, image, sort order and SEO. Collection products and metafields are separately paginated.',
  customers: 'Name, contact details, default address, tags, notes, state, order count and amount spent. Additional addresses, orders and metafields are separately paginated.',
  orders: 'Customer, shipping/billing addresses, financial and fulfillment status, cancellation, total/subtotal, shipping, tax and discounts with currency. Line items, fulfillment orders and metafields are separately paginated. This reads Shopify and does not enqueue an ERP sync.',
  locations: 'Active status, online fulfillment setting and address.',
  'inventory-items': 'SKU, tracking flag, shipping requirement, unit cost, weight and timestamps. Use levels for stock quantities by location.',
};

export const shopifyPaths: Record<string, object> = {};
for (const resource of resources) {
  const base = { tags: [tag(resource.path)], security, description: `${details[resource.path]} Required Shopify access: ${resource.scope}. Results come from the configured store only. Reads do not import products/customers into ERP.` };
  shopifyPaths[`${prefix}/${resource.path}`] = { get: { ...base, operationId: `shopifyList${resource.type}`, summary: `List Shopify ${resource.path}`,
    parameters: [...pagination, ...(resource.search ? [{ name: 'query', in: 'query', description: 'Shopify search expression, e.g. status:active for products or status:any for orders. Supported filters depend on the resource.', schema: { type: 'string', maxLength: 1000 } }] : [])],
    responses: { ...errors, '200': json('One page; follow pageInfo.endCursor while hasNextPage is true.', connection) },
  } };
  shopifyPaths[`${prefix}/${resource.path}/{id}`] = { get: { ...base, operationId: `shopifyGet${resource.type}`, summary: `Get Shopify ${resource.type} details`, parameters: [id(resource.type)], responses: { ...errors, '200': json(details[resource.path]) } } };
}
for (const child of children) {
  shopifyPaths[`${prefix}/${child.parent}/{id}/${child.path}`] = { get: {
    tags: [tag(child.parent)], security, operationId: `shopify${child.type}${child.field}`, summary: `List ${child.parent} ${child.path}`,
    description: `Paginated ${child.path} for one Shopify ${child.type}. Required Shopify access: ${child.scope}. Follow pageInfo.endCursor to retrieve all related details.`,
    parameters: [id(child.type), ...pagination], responses: { ...errors, '200': json('One page of related details.', connection) },
  } };
}
const sync = { tags: ['Shopify sync'], security };
shopifyPaths[`${prefix}/connection`] = { get: { ...sync, operationId: 'shopifyConnection', summary: 'Check Shopify connection and granted scopes',
  description: 'Acquires or renews the access token on the backend and returns shop metadata and granted scopes. Never returns the Shopify token or client secret.', responses: { ...errors, '200': json('Connected shop and currentAppInstallation.accessScopes') } } };
shopifyPaths[`${prefix}/shop`] = { get: { ...sync, operationId: 'shopifyShop', summary: 'Get Shopify store details',
  responses: { ...errors, '200': json('Store ID, name, domains, contact emails, currency, timezone and plan.') } } };
shopifyPaths[`${prefix}/webhooks`] = { get: { ...sync, operationId: 'shopifyWebhooks', summary: 'List app webhook subscriptions', parameters: pagination,
  responses: { ...errors, '200': json('Subscription IDs, topics, callback URIs and formats.', connection) } } };
shopifyPaths[`${prefix}/webhooks/register`] = { post: { ...sync, operationId: 'shopifyRegisterWebhooks', summary: 'Register the four order webhook topics',
  description: 'Registers orders/create, orders/updated, orders/cancelled and orders/paid using backend SHOPIFY_WEBHOOK_URL. Existing matching subscriptions are reused. Configure and deploy the public HTTPS endpoint first. No request body is needed.',
  responses: { ...errors, '200': json('Per-topic CREATED or EXISTS results.') } } };
shopifyPaths[`${prefix}/sync/status`] = { get: { ...sync, operationId: 'shopifySyncStatus', summary: 'Get ERP sync queue counts',
  responses: { ...errors, '200': json('Queue counts by state for the configured shop.') } } };
shopifyPaths[`${prefix}/sync/orders/{id}`] = {
  get: { ...sync, operationId: 'shopifyOrderSyncStatus', summary: 'Get an order’s ERP sync status', parameters: [id('Order')],
    description: 'Returns state, revision, retry count, next available time, last error code and last synced time. Does not expose the stored customer snapshot.', responses: { ...errors, '200': json('Queue status for one Shopify order.') } },
  post: { ...sync, operationId: 'shopifyQueueOrder', summary: 'Queue or retry one Shopify order for ERP sync', parameters: [id('Order')],
    description: 'Verifies order access in the configured shop and durably queues the ID. Requires read_orders. No body is needed. A running Shopify worker and configured ERP upsert endpoint are required for delivery.',
    responses: { ...errors, '202': json('Order queued; ERP delivery is not yet confirmed.') } },
};
shopifyPaths[`${prefix}/sync/backfill`] = { post: { ...sync, operationId: 'shopifyBackfillPage', summary: 'Queue one page of historical orders for ERP sync',
  description: 'Requires read_all_orders plus read_orders or write_orders. Call repeatedly with endCursor as after until hasNextPage is false. Each request queues at most 100 orders, including closed/cancelled orders. Replays coalesce by order ID. If a request fails partway, retry the same page. This queues work; it does not run the worker.',
  requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', additionalProperties: false, properties: {
    first: { type: 'integer', minimum: 1, maximum: 100, default: 25 }, after: { type: 'string', maxLength: 2048 },
  }, example: { first: 25 } } } } }, responses: { ...errors, '202': json('Queued count, hasNextPage, endCursor and delivery notice.') },
} };
shopifyPaths[`${prefix}/sync/retry-dead`] = { post: { ...sync, operationId: 'shopifyRetryDead', summary: 'Requeue failed Shopify ERP sync orders',
  description: 'Resets DEAD rows for the configured shop after you fix the Shopify or ERP failure. No request body is needed.', responses: { ...errors, '202': json('Number of requeued orders.') } } };

export const shopifyTags = [
  { name: 'Shopify catalogue', description: 'Read products, variants, images/media, collections and metafields from Shopify. Requires backend admin authentication and read_products.' },
  { name: 'Shopify customers', description: 'Read customers, addresses and order history. Requires read_customers and applicable protected customer data approval.' },
  { name: 'Shopify orders', description: 'Read orders, totals, line items, metafields and fulfillment orders.' },
  { name: 'Shopify inventory', description: 'Read inventory items, stock levels and locations. Additional read_inventory/read_locations scopes may need to be granted in Shopify.' },
  { name: 'Shopify sync', description: 'Backend connection, store details, webhook subscriptions and ERP sync controls. Authorize with ADMIN_API_TOKEN; never paste Shopify credentials into Swagger.' },
];
