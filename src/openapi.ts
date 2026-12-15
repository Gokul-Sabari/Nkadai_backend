import { modulePaths } from './modules/openapi.js';
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const response = (description: string, schema: object = { type: 'object', additionalProperties: true }) => ({ description, content: { 'application/json': { schema } } });
const parameter = (name: string) => [{ name, in: 'path', required: true, schema: { type: 'string' } }];
const storeScope = [{ name: 'storefrontId', in: 'query', required: true, schema: { type: 'string', maxLength: 100 } }];
const customerScope = { name: 'userId', in: 'query', required: true, schema: { type: 'string', maxLength: 100 } };
const body = (schema: object) => ({ required: true, content: { 'application/json': { schema } } });
const errors = { '403': response('Account scope mismatch'), '400': response('Invalid request'), '404': response('Resource not found'), '500': response('Internal server error') };
export const openapi = {
  openapi: '3.0.3',
  info: { title: 'Nkadai Account Portal API', version: '2.0.0', description: 'Modular customer accounts, brand preferences, catalogue, reviews, recipes, subtotal quotes and durable ERP order requests. ERP placement requires the separately configured idempotent ERP gateway; queued requests are not confirmed purchases.' },
  servers: [{ url: '/' }],
  paths: {
    '/api/auth/otp/request': { post: { summary: 'Send a WhatsApp login code for the verified request hostname', requestBody: body({ type: 'object', required: ['phone'], additionalProperties: false, properties: { phone: { type: 'string', example: '+919876543210' } } }), responses: { '202': response('Request ID, expiry and resend delay'), '429': response('Rate limit'), '503': response('Delivery not configured or unavailable'), ...errors } } },
    '/api/auth/otp/verify': { post: { summary: 'Verify once, register or find the phone account, rotate sessions and return a bearer token', requestBody: body({ type: 'object', required: ['requestId', 'code'], additionalProperties: false, properties: { requestId: { type: 'string', format: 'uuid' }, code: { type: 'string', pattern: '^\\d{6}$' } } }), responses: { '200': response('Token, expiry and customer summary; keep token private'), '401': response('Invalid or expired code'), ...errors } } },
    '/api/auth/logout': { post: { security: [{ bearerAuth: [] }], summary: 'Revoke the current session', responses: { '204': { description: 'Logged out' }, '401': response('Login required'), ...errors } } },
    ...Object.fromEntries(['', '/profile', '/orders', '/creations'].map(suffix => [`/api/me${suffix}`, { get: {
      security: [{ bearerAuth: [] }], summary: suffix === '' ? 'Current customer and storefront' : `Current customer ${suffix.slice(1)}`,
      parameters: ['/orders', '/creations'].includes(suffix) ? [{ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } }] : [],
      responses: { '200': response('Customer-owned results'), '401': response('Login required'), ...errors },
    } }])),
    '/api/combos': { get: { summary: 'List published combos as single catalogue items, with contents, price and calculated nutrition', parameters: storeScope, responses: { '200': response('Combos', { type: 'array', items: { type: 'object', additionalProperties: true } }), ...errors } } },
    '/health': { get: { summary: 'Liveness check', responses: { '200': response('OK') } } },
    '/api/products': { get: { summary: 'List published storefront products joined to existing ERP master', parameters: storeScope, responses: { '200': response('Products', { type: 'array', items: ref('Product') }), ...errors } } },
    '/api/users/{userId}/profile': { get: { security: [{ bearerAuth: [] }], summary: 'Calculate preferences from reviewed completed purchases within this storefront', parameters: [...parameter('userId'), ...storeScope], responses: { '401': response('Login required'), '200': response('Weighted customer profile; null profile without reviews'), ...errors } } },
    '/api/order-items/{orderItemId}/review': { put: { security: [{ bearerAuth: [] }], summary: 'Create or replace a completed purchased item review in this storefront', parameters: [...parameter('orderItemId'), ...storeScope, customerScope], requestBody: body(ref('ReviewInput')), responses: { '401': response('Login required'), '200': response('Review saved'), ...errors } } },
    '/api/fusions/preview': { post: { security: [{ bearerAuth: [] }], summary: 'Calculate recipe and differences from customer preference without saving', requestBody: body(ref('FusionInput')), responses: { '401': response('Login required'), '200': response('Calculated fusion'), ...errors } } },
    '/api/fusions': { post: { security: [{ bearerAuth: [] }], summary: 'Save a recipe and return its calculation', requestBody: body(ref('FusionInput')), responses: { '401': response('Login required'), '201': response('Fusion saved'), ...errors } } },
    ...modulePaths,
  },
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } }, schemas: {
    Product: { type: 'object', properties: Object.fromEntries(['id', 'name', 'slug', 'sweet', 'hot', 'salt', 'umami', 'strength', 'caloriesPer100g', 'flavours'].map(key => [key, key === 'flavours' ? { type: 'array', items: { type: 'object' } } : { type: ['id', 'name', 'slug'].includes(key) ? 'string' : 'number' }])) },
    ReviewInput: { type: 'object', required: ['stars'], additionalProperties: false, properties: { stars: { type: 'integer', minimum: 1, maximum: 5 }, comment: { type: 'string', maxLength: 2000 } }, example: { stars: 5, comment: 'Loved the caramel flavour' } },
    FusionInput: { type: 'object', required: ['storefrontId', 'userId', 'name', 'items'], additionalProperties: false, properties: {
      storefrontId: { type: 'string', maxLength: 100 }, userId: { type: 'string', maxLength: 100 }, name: { type: 'string', minLength: 1, maxLength: 200 },
      items: { type: 'array', minItems: 2, maxItems: 30, description: 'Unique products; exactly one base. Grams must be positive.', items: { type: 'object', required: ['productId', 'grams', 'isBase'], properties: { productId: { type: 'string' }, grams: { type: 'number', exclusiveMinimum: true, minimum: 0, maximum: 100000 }, isBase: { type: 'boolean' } } } },
    }, example: { storefrontId: 'YOUR_STOREFRONT_ID', userId: 'YOUR_CUSTOMER_ID', name: 'My fusion', items: [{ productId: 'EC_PRODUCT_PROFILE_ID_1', grams: 50, isBase: true }, { productId: 'EC_PRODUCT_PROFILE_ID_2', grams: 20, isBase: false }, { productId: 'EC_PRODUCT_PROFILE_ID_3', grams: 10, isBase: false }] } },
  } },
};
