import { writeFile } from 'node:fs/promises';
import { openapi } from '../dist/openapi.js';

const spec = JSON.parse(JSON.stringify(openapi));
spec.info.title = 'Nkadai ERP product and customer API';
spec.info.description = 'Normal ERP-backed catalogue, descriptions, taste/flavour calculations, customer sessions, recipes, reviews and order requests. See erp-api-parameters.md for parameter rules and ERP dependencies.';
spec.paths = Object.fromEntries(Object.entries(spec.paths).filter(([path]) => !path.includes('shopify')));
spec.tags = [];
delete spec.components.securitySchemes.shopifyAdmin;

const recipe = { name: 'My mix', items: [{ productId: '{{productId}}', grams: 75, isBase: true }, { productId: '{{productId2}}', grams: 25, isBase: false }] };
const bodies = {
  'POST /api/auth/otp/request': { phone: '{{phone}}' },
  'POST /api/auth/otp/verify': { requestId: '{{requestId}}', code: '{{otpCode}}' },
  'PATCH /api/me': { name: 'Customer name' },
  'PATCH /api/me/profiles/{brandId}': { sweet: 6, hot: 2, salt: 3, umami: 4, strength: 5, healthNotes: null },
  'POST /api/me/creations/preview': recipe,
  'POST /api/me/creations': recipe,
  'PUT /api/me/creations/{id}': recipe,
  'POST /api/fusions/preview': { storefrontId: '{{storefrontId}}', userId: '{{userId}}', ...recipe },
  'POST /api/fusions': { storefrontId: '{{storefrontId}}', userId: '{{userId}}', ...recipe },
  'POST /api/checkout/quotes': { lines: [{ kind: 'PRODUCT', productId: '{{productId}}', quantity: 2 }] },
  'POST /api/me/orders': { quoteId: '{{quoteId}}', shippingAddress: 'Customer name, street, city, postcode and delivery contact' },
  'PUT /api/order-items/{orderItemId}/review': { stars: 5, comment: 'Loved the flavour' },
  'POST /api/admin/storefronts': { slug: 'nkadai', name: 'Nkadai', isActive: true, legacyBrandIds: [], legacyProductGroupIds: [] },
  'PUT /api/admin/products': { legacyProductId: '{{legacyProductId}}', slug: 'caramel-popcorn', name: 'Caramel popcorn', description: 'Crunchy popcorn with caramel coating.',
    sweet: 8, hot: 1, salt: 2, umami: 1, strength: 6, caloriesPer100g: 420, flavours: [{ name: 'caramel', score: 9 }] },
  'PATCH /api/admin/products/{id}/description': { description: 'Updated product description.' },
  'PUT /api/admin/storefronts/{storefrontId}/products/{productId}': { slug: 'caramel-popcorn', isPublished: true, displayOrder: 0, priceOverride: null },
  'PUT /api/admin/storefronts/{storefrontId}/domains': { hostname: 'localhost', isActive: true, ownershipVerified: true },
  'PUT /api/admin/storefronts/{storefrontId}/combos': { slug: 'movie-mix', name: 'Movie mix', description: 'A caramel and cheese combination.', price: '199.00', isPublished: true,
    items: [{ productId: '{{productId}}', quantity: 1, gramsPerUnit: 70, allocationWeight: '7', displayOrder: 0 },
      { productId: '{{productId2}}', quantity: 1, gramsPerUnit: 30, allocationWeight: '3', displayOrder: 1 }] },
  'PATCH /api/admin/orders/{id}/status': { status: 'COMPLETED', erpStatusConfirmed: true },
};
function valueFor(name, path) {
  if (name === 'id' && path === '/api/products/{id}') return '{{legacyProductId}}';
  if (name !== 'id') return `{{${name === 'brandId' ? 'legacyBrandId' : name}}}`;
  if (path.includes('outbox')) return '{{taskId}}';
  if (path.includes('orders')) return '{{orderId}}';
  if (path.includes('deliveries')) return '{{deliveryId}}';
  if (path.includes('creations')) return '{{fusionId}}';
  if (path.includes('combos')) return '{{comboId}}';
  return '{{productId}}';
}
function category(path) {
  if (path.startsWith('/api/admin')) return 'Administration';
  if (path.includes('/auth')) return 'Customer login';
  if (path.includes('creations') || path.includes('fusions')) return 'Fusion recipes';
  if (path.includes('orders') || path.includes('deliveries') || path.includes('checkout') || path.includes('review')) return 'Orders and reviews';
  if (path.includes('/me') || path.includes('/users')) return 'Customer profile';
  return 'Catalogue and health';
}
const groups = new Map();
for (const [path, operations] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(operations)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    const key = `${method.toUpperCase()} ${path}`;
    const parameters = operation.parameters || [];
    const urlPath = path.replace(/\{([^}]+)\}/g, (_, name) => valueFor(name, path));
    const query = parameters.filter(p => p.in === 'query').map(p => ({ key: p.name,
      value: p.schema.default !== undefined ? String(p.schema.default) : p.name === 'slug' && path === '/api/storefronts' ? 'nkadai' : valueFor(p.name, path),
      disabled: !p.required && !(p.name === 'slug' && path === '/api/storefronts'), description: p.description || '',
    }));
    const headers = parameters.filter(p => p.in === 'header').map(p => ({ key: p.name,
      value: p.name === 'Idempotency-Key' ? '{{idempotencyKey}}' : valueFor(p.name, path), description: p.description || '',
    }));
    const scope = operation.security?.[0];
    const token = scope && ('adminAuth' in scope ? '{{adminToken}}' : '{{customerToken}}');
    const bodySchema = operation.requestBody?.content?.['application/json']?.schema;
    const body = bodies[key] || bodySchema?.example;
    if (bodySchema && !body) throw new Error(`Missing executable body example: ${key}`);
    if (body) headers.push({ key: 'Content-Type', value: 'application/json' });
    const activeQuery = query.filter(p => !p.disabled).map(p => `${p.key}=${p.value}`).join('&');
    const item = { name: `${key} — ${operation.summary}`, request: {
      method: method.toUpperCase(), header: headers,
      auth: token ? { type: 'bearer', bearer: [{ key: 'token', value: token, type: 'string' }] } : { type: 'noauth' },
      url: { raw: `{{baseUrl}}${urlPath}${activeQuery ? `?${activeQuery}` : ''}`, host: ['{{baseUrl}}'], path: urlPath.slice(1).split('/'), query },
      description: `${operation.summary}\n\n${operation.description || ''}\n\nSee erp-api-parameters.md. Examples are illustrative; replace product facts and IDs with confirmed ERP data. Requests are not run automatically.`,
      ...(body ? { body: { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } } } : {}),
    }, response: [] };
    if (key === 'GET /api/storefronts') item.event = [{ listen: 'test', script: { type: 'text/javascript', exec: [
      'if (pm.response.code === 200) {',
      '  const body = pm.response.json();',
      '  if (body.items && body.items.length) pm.collectionVariables.set("storefrontId", body.items[0].id);',
      '  else pm.collectionVariables.unset("storefrontId");',
      '}',
    ] } }];
    const group = category(path);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(item);
  }
}
const variables = { baseUrl: 'http://localhost:3000', adminToken: '', customerToken: '', storefrontId: '',
  legacyProductId: '', productId: '', productId2: '', legacyBrandId: '', packId: '', posBrandId: '', userId: '', comboId: '', fusionId: '',
  orderId: '', orderItemId: '', deliveryId: '', stockId: '', taskId: '', quoteId: '', requestId: '', phone: '', otpCode: '', cursor: '',
  idempotencyKey: 'order-request-20261217-001' };
const collection = {
  info: { name: 'Nkadai normal ERP APIs', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    description: spec.info.description + '\nTokens are intentionally empty. See the guide for execution order. Reuse an idempotency key only for retries of the exact same order body; use a new key for a new checkout.' },
  variable: Object.entries(variables).map(([key, value]) => ({ key, value, type: 'string' })),
  item: [...groups].map(([name, item]) => ({ name, item })),
};
await writeFile(new URL('../docs/erp-openapi.json', import.meta.url), JSON.stringify(spec, null, 2) + '\n');
await writeFile(new URL('../docs/nkadai-erp.postman_collection.json', import.meta.url), JSON.stringify(collection, null, 2) + '\n');
console.log(`Exported ${collection.item.reduce((n, group) => n + group.item.length, 0)} normal API requests; no credentials included.`);
