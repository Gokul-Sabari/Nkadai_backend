const request = (schema: object) => ({ required: true, content: { 'application/json': { schema } } });
const json = (description: string) => ({ description, content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } });
const id = { type: 'string', minLength: 1, maxLength: 100 };
const security = [{ bearerAuth: [] }];
const pagination = [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
  { name: 'cursor', in: 'query', schema: { type: 'string' } }];
const path = (name: string) => ({ name, in: 'path', required: true, schema: id });
const responses = { '200': json('Success'), '400': json('Validation error'), '401': json('Login required'), '404': json('Not found'), '409': json('Conflict'), '503': json('Temporary overload or dependency unavailable; obey Retry-After') };
const recipe = { type: 'object', required: ['name', 'items'], additionalProperties: false, properties: {
  name: { type: 'string', minLength: 1, maxLength: 200 }, items: { type: 'array', minItems: 2, maxItems: 30, items: {
    type: 'object', required: ['productId', 'grams', 'isBase'], additionalProperties: false,
    properties: { productId: id, grams: { type: 'number', minimum: 0, exclusiveMinimum: true, maximum: 100000 }, isBase: { type: 'boolean' } },
  } },
} };
const admin = (summary: string, parameters: object[] = []) => ({ security, summary: `Administrator: ${summary}`, parameters, responses });
const decimal = { type: 'string', pattern: '^\\d{1,16}(?:\\.\\d{1,2})?$' };
const score = { type: 'number', minimum: 0, maximum: 10 };
const productFacts = { type: 'object', additionalProperties: false,
  required: ['legacyProductId','slug','name','sweet','hot','salt','umami','strength','caloriesPer100g'], properties: {
    legacyProductId: { type: 'string', pattern: '^[1-9]\\d{0,18}$' }, slug: id, name: { type: 'string', maxLength: 200 },
    sweet: score, hot: score, salt: score, umami: score, strength: score, caloriesPer100g: { type: 'number', minimum: 0, maximum: 10000 },
    flavours: { type: 'array', maxItems: 50, items: { type: 'object', additionalProperties: false, required: ['name','score'], properties: { name: { type: 'string', minLength: 1, maxLength: 200 }, score } } },
  },
};
const comboFacts = { type: 'object', additionalProperties: false, required: ['slug','name','price','items'], properties: {
  slug: id, name: { type: 'string', maxLength: 200 }, price: decimal, description: { type: 'string', maxLength: 2000, nullable: true }, imageUrl: { type: 'string', format: 'uri', maxLength: 1000, nullable: true }, isPublished: { type: 'boolean', default: false },
  items: { type: 'array', minItems: 2, maxItems: 30, items: { type: 'object', additionalProperties: false, required: ['productId','quantity','gramsPerUnit','allocationWeight'], properties: {
    productId: id, quantity: { type: 'integer', minimum: 1, maximum: 100 }, gramsPerUnit: { type: 'number', minimum: 0, exclusiveMinimum: true, maximum: 100000 },
    allocationWeight: { type: 'string', pattern: '^\\d{1,12}(?:\\.\\d{1,6})?$' }, displayOrder: { type: 'integer', minimum: 0, maximum: 100000 },
  } } },
} };

export const modulePaths = {
  '/ready': { get: { summary: 'Readiness checks SQL Server; returns 503 while draining or unavailable', responses: { '200': json('Ready'), '503': json('Not ready') } } },
  '/metrics': { get: admin('process metrics') },
  '/api/me': {
    get: { security, summary: 'Current customer and storefront', responses },
    patch: { security, summary: 'Update customer display name', requestBody: request({ type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string', minLength: 1, maxLength: 200 } } }), responses },
  },
  '/api/me/profiles/{brandId}': {
    get: { security, summary: 'Explicit preferences and review-weighted profile for an ERP brand ID', parameters: [path('brandId')], responses },
    patch: { security, summary: 'Update explicitly entered brand preferences; calculated estimates stay separate', parameters: [path('brandId')], requestBody: request({ type: 'object', additionalProperties: false, properties: {
      ...Object.fromEntries(['sweet','hot','salt','umami','strength'].map(key => [key, { type: 'number', minimum: 0, maximum: 10, nullable: true }])),
      healthNotes: { type: 'string', maxLength: 2000, nullable: true },
    } }), responses },
  },
  '/api/checkout/quotes': { post: { security, summary: 'Create a five-minute server-priced subtotal quote; stock, taxes and final invoice require ERP confirmation', requestBody: request({
    type: 'object', required: ['lines'], additionalProperties: false, properties: { lines: { type: 'array', minItems: 1, maxItems: 30, items: { oneOf: [
      { type: 'object', required: ['kind','productId','quantity'], additionalProperties: false, properties: { kind: { type: 'string', enum: ['PRODUCT'] }, productId: id, quantity: { type: 'integer', minimum: 1, maximum: 100 } } },
      { type: 'object', required: ['kind','comboId','quantity'], additionalProperties: false, properties: { kind: { type: 'string', enum: ['COMBO'] }, comboId: id, quantity: { type: 'integer', minimum: 1, maximum: 100 } } },
    ] } } },
  }), responses: { ...responses, '201': json('Quote created') } } },
  '/api/me/orders': {
    get: { security, summary: 'List owned orders; prefer cursor pagination', parameters: pagination, responses },
    post: { security, summary: 'Queue an order request atomically; 202 is not confirmation of ERP placement or payment', parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 16, maxLength: 100 } }],
      requestBody: request({ type: 'object', required: ['quoteId','shippingAddress'], additionalProperties: false, properties: { quoteId: id, shippingAddress: { type: 'string', minLength: 10, maxLength: 2000 } } }),
      responses: { ...responses, '202': json('Order request and outbox task persisted'), '200': json('Idempotent replay of existing request') },
    },
  },
  '/api/me/orders/{id}': { get: { security, summary: 'Read an owned order and its current status', parameters: [path('id')], responses } },
  '/api/me/creations': {
    get: { security, summary: 'List owned recipes; prefer cursor pagination', parameters: pagination, responses },
    post: { security, summary: 'Save a gram recipe using session ownership', requestBody: request(recipe), responses: { ...responses, '201': json('Recipe created') } },
  },
  '/api/me/creations/{id}': {
    get: { security, summary: 'Reopen an owned recipe', parameters: [path('id')], responses },
    put: { security, summary: 'Replace an owned recipe and recalculate its profile', parameters: [path('id')], requestBody: request(recipe), responses },
  },
  '/api/admin/storefronts': { post: { ...admin('upsert storefront and additive ERP brand/group selectors'), requestBody: request({ type: 'object', required: ['slug','name'], properties: { slug: id, name: { type: 'string' }, isActive: { type: 'boolean' }, legacyBrandIds: { type: 'array', items: { type: 'integer' } }, legacyProductGroupIds: { type: 'array', items: { type: 'integer' } } } }), responses: { ...responses, '201': json('Storefront saved') } } },
  '/api/admin/products': { put: { ...admin('upsert curated ERP product taste/flavour facts'), requestBody: request(productFacts) } },
  '/api/admin/storefronts/{storefrontId}/products/{productId}': { put: { ...admin('upsert product publication and price override', [path('storefrontId'),path('productId')]), requestBody: request({ type: 'object', required: ['slug'], properties: { slug: id, isPublished: { type: 'boolean' }, priceOverride: { type: 'string', nullable: true, pattern: '^\\d{1,16}(?:\\.\\d{1,2})?$' }, displayOrder: { type: 'integer', minimum: 0 } } }) } },
  '/api/admin/storefronts/{storefrontId}/combos': { put: { ...admin('upsert one-price combo and product components', [path('storefrontId')]), requestBody: request(comboFacts) } },
  '/api/admin/storefronts/{storefrontId}/domains': { put: { ...admin('attest verified hostname ownership and configure login routing', [path('storefrontId')]), requestBody: request({ type: 'object', required: ['hostname','isActive','ownershipVerified'], properties: { hostname: { type: 'string' }, isActive: { type: 'boolean' }, ownershipVerified: { type: 'boolean' } } }) } },
  '/api/admin/outbox': { get: { ...admin('list at most 100 tasks without private payloads'), parameters: [{ name: 'state', in: 'query', schema: { type: 'string', enum: ['PENDING','PROCESSING','COMPLETED','DEAD'], default: 'DEAD' } }] } },
  '/api/admin/outbox/{id}/retry': { post: { ...admin('retry a dead task after investigating ERP status; ERP order-ID deduplication is mandatory', [path('id')]), responses: { ...responses, '202': json('Retry queued') } } },
  '/api/admin/orders/{id}/status': { patch: { ...admin('confirm completed or cancelled ERP status for a fully linked PLACED order', [path('id')]), requestBody: request({ type: 'object', required: ['status','erpStatusConfirmed'], additionalProperties: false, properties: { status: { type: 'string', enum: ['COMPLETED','CANCELLED'] }, erpStatusConfirmed: { type: 'boolean', enum: [true] } } }) } },
};
