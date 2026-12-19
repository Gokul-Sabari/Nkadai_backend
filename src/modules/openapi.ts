const request = (schema: object) => ({ required: true, content: { 'application/json': { schema } } });
const json = (description: string) => ({ description, content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } });
const id = { type: 'string', minLength: 1, maxLength: 100 };
const security = [{ bearerAuth: [] }];
const pagination = [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
  { name: 'cursor', in: 'query', description: 'Opaque nextCursor from the preceding response; use with page 1.', schema: { type: 'string', maxLength: 500 } },
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 1 }, description: 'Use page or cursor pagination; do not combine cursor with page greater than 1.' }];
const path = (name: string) => ({ name, in: 'path', required: true, schema: id });
const responses = { '200': json('Success'), '400': json('Validation error'), '401': json('Login required'), '404': json('Not found'), '409': json('Conflict'), '503': json('Temporary overload or dependency unavailable; obey Retry-After') };
const recipe = { type: 'object', required: ['name', 'items'], additionalProperties: false, properties: {
  name: { type: 'string', minLength: 1, maxLength: 200 }, items: { type: 'array', minItems: 2, maxItems: 30, items: {
    type: 'object', required: ['productId', 'grams', 'isBase'], additionalProperties: false,
    properties: { productId: id, grams: { type: 'number', minimum: 0, exclusiveMinimum: true, maximum: 100000 }, isBase: { type: 'boolean' } },
  } },
}, example: { name: 'My mix', items: [{ productId: 'PRODUCT_ID_A', grams: 75, isBase: true }, { productId: 'PRODUCT_ID_B', grams: 25, isBase: false }] } };
const admin = (summary: string, parameters: object[] = []) => ({ security: [{ adminAuth: [] }], summary: `Administrator: ${summary}`, parameters, responses });
const storefront = { name: 'storefrontId', in: 'query', required: true, description: 'Use items[0].id from GET /api/storefronts?slug=nkadai. In Swagger paste the actual ID, not {{storefrontId}}. In Postman set the storefrontId variable first. Unresolved placeholders return 400; nonexistent/inactive stores return 404.', schema: id };
const catalogPagination = [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 } },
  { name: 'cursor', in: 'query', description: 'Pass the previous X-Next-Cursor response header.', schema: id }];
const catalogPage = (description: string, schema: object) => ({ description, headers: {
  'X-Next-Cursor': { description: 'Cursor for the next page; absent on the last page.', schema: { type: 'string' } },
}, content: { 'application/json': { schema: { type: 'object', required: ['items', 'nextCursor', 'message'], properties: {
  items: { type: 'array', items: schema }, nextCursor: { type: 'string', nullable: true }, message: { type: 'string' },
} }, examples: { empty: { summary: 'No matching data', value: { items: [], nextCursor: null, message: 'No data available.' } } } } } });
const decimal = { type: 'string', pattern: '^\\d{1,16}(?:\\.\\d{1,2})?$' };
const score = { type: 'number', minimum: 0, maximum: 10 };
const productFacts = { type: 'object', additionalProperties: false,
  required: ['legacyProductId','slug','name','sweet','hot','salt','umami','strength','caloriesPer100g'], properties: {
    legacyProductId: { type: 'string', pattern: '^[1-9]\\d{0,18}$' }, slug: id, name: { type: 'string', maxLength: 200 },
    description: { type: 'string', maxLength: 4000, nullable: true, description: 'Ecommerce description for the ERP-linked product. Omit to preserve on update; null clears it.' },
    sweet: score, hot: score, salt: score, umami: score, strength: score, caloriesPer100g: { type: 'number', minimum: 0, maximum: 10000 },
    flavours: { type: 'array', maxItems: 50, items: { type: 'object', additionalProperties: false, required: ['name','score'], properties: { name: { type: 'string', minLength: 1, maxLength: 200 }, score } } },
  }, example: { legacyProductId: '123', slug: 'caramel-popcorn', name: 'Caramel popcorn', description: 'Crunchy popcorn with caramel coating.',
    sweet: 8, hot: 1, salt: 2, umami: 1, strength: 6, caloriesPer100g: 420, flavours: [{ name: 'caramel', score: 9 }] },
};
const comboFacts = { type: 'object', additionalProperties: false, required: ['slug','name','price','items'], properties: {
  slug: id, name: { type: 'string', maxLength: 200 }, price: decimal, description: { type: 'string', maxLength: 2000, nullable: true }, imageUrl: { type: 'string', format: 'uri', maxLength: 1000, nullable: true }, isPublished: { type: 'boolean', default: false },
  items: { type: 'array', minItems: 2, maxItems: 30, items: { type: 'object', additionalProperties: false, required: ['productId','quantity','gramsPerUnit','allocationWeight'], properties: {
    productId: id, quantity: { type: 'integer', minimum: 1, maximum: 100 }, gramsPerUnit: { type: 'number', minimum: 0, exclusiveMinimum: true, maximum: 100000 },
    allocationWeight: { type: 'string', pattern: '^\\d{1,12}(?:\\.\\d{1,6})?$' }, displayOrder: { type: 'integer', minimum: 0, maximum: 100000 },
  } } },
} };

export const modulePaths = {
  '/api/me/deliveries': { get: { security, summary: 'List purchased ERP delivery invoices with stock items and your reviews',
    description: 'Matches the signed-in customer verified WhatsApp number to every matching retailer ID. Reads delivery headers and stock rows where Delivery_Order_Id = Do_Id. Adds retailerName/retailerCode, branchName/branchCode, voucherTypeName, deliveryPersonName, deliveryStatusName and cancelStatusName. Stock items include productName/productCode/productDescription, image fields, brandName, productGroupName, packName, posBrandName, godownName and unit names. Master joins retain historical purchases; missing or ambiguous matches return null. No storefront query is needed. Each stock item has a string id (DO_St_Id), productId (Item_Id), and review. Empty history returns an empty items array.', parameters: pagination, responses } },
  '/api/me/deliveries/{id}': { get: { security, summary: 'Read one owned delivery invoice, stock details and master names', parameters: [path('id')], responses } },
  '/api/me/delivery-items/{stockId}/review': Object.fromEntries(['post', 'put'].map(method => [method, {
    security, summary: 'Create or update your review of a purchased delivery product', parameters: [path('stockId')],
    description: 'Use the stock item id from GET /api/me/deliveries. Each item exposes canReview and reviewEligibilityReason. Product and invoice IDs are derived from ERP, never supplied by the caller. Requires positive billed quantity and the configured eligible delivery/cancellation status codes. One review per customer and stock item; repeating the request updates it. Review writes require REVIEW_DELIVERY_STATUS and REVIEW_ACTIVE_CANCEL_STATUS. Returns 404 for an unowned or missing purchase; 409 with an eligibility reason for an owned item that is pending delivery, uncompleted or invalid.',
    requestBody: request({ type: 'object', required: ['stars'], additionalProperties: false, properties: {
      stars: { type: 'integer', minimum: 1, maximum: 5 }, comment: { type: 'string', maxLength: 2000 },
    }, example: { stars: 5, comment: 'Good product' } }), responses,
  }])),
  '/api/storefronts': { get: { summary: 'Find active storefront IDs, including Nkadai', parameters: [
    { name: 'slug', in: 'query', schema: { type: 'string', example: 'nkadai', maxLength: 100 } }, ...catalogPagination,
  ], responses: { ...responses, '200': catalogPage('Active storefront identifiers and names', { type: 'object', properties: { id, slug: id, name: { type: 'string' } } }) } } },
  '/api/products': { get: { summary: 'List active tbl_Product_Master products; no login or storefront required', parameters: [
    { name: 'brandId', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 2147483647 } },
    { name: 'packId', in: 'query', description: 'Filter by tbl_Product_Master.Pack_Id.', schema: { type: 'integer', minimum: 1, maximum: 2147483647 } },
    { name: 'posBrandId', in: 'query', description: 'Filter by tbl_Product_Master.Pos_Brand_Id (distinct from Brand).', schema: { type: 'integer', minimum: 1, maximum: 2147483647 } },

    { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 } },
    { name: 'cursor', in: 'query', description: 'Previous nextCursor: string ERP Product_Id.', schema: { type: 'string', pattern: '^[1-9]\\d{0,18}$' } },
  ], responses: { ...responses, '200': catalogPage('All tbl_Product_Master columns plus brand/group names, packName, packCompanyId and posBrandName. Missing or ambiguous master matches return null. IDs are ERP IDs; ecommerce checkout still requires published ecommerce product IDs.', { $ref: '#/components/schemas/ErpProduct' }) } } },
  '/api/products/{id}': { get: { summary: 'Get active ERP product details by Product_Id', parameters: [path('id')],
    description: 'Use the numeric string id from GET /api/products. Existing ecommerce IDs remain supported with an optional storefrontId for a single shop.',
    responses: { ...responses, '200': { description: 'ERP product details', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErpProduct' } } } } } } },
  '/api/flavours': { get: { summary: 'List flavour names used by published storefront products', parameters: [storefront, ...catalogPagination],
    responses: { ...responses, '200': catalogPage('Flavour identifiers and names', { type: 'object', properties: { id, name: { type: 'string' } } }) } } },
  '/api/combos': { get: { summary: 'List published single-price combos with product descriptions and calculated taste/nutrition', parameters: [storefront, ...catalogPagination],
    responses: { ...responses, '200': catalogPage('Published combos and their calculations', { type: 'object', additionalProperties: true }) } } },
  '/api/combos/{id}': { get: { summary: 'Get one published combo, its components and calculated profile', parameters: [path('id'), storefront], responses } },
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
    get: { security, summary: 'List ERP sales orders and stock details by verified retailer WhatsApp number', description: 'Matches the signed-in customer phone to tbl_Retailers_Master.Whatsapp, allowing international prefixes and punctuation. Verified +91 mobile numbers also match Indian 10-digit and 0-prefixed retailer numbers. Returns tbl_Sales_Order_Gen_Info headers with nested stock items from tbl_Sales_Order_Stock_Info. No match returns an empty list. Supports page or cursor pagination.', parameters: pagination, responses },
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
  '/api/me/creations/preview': { post: { security, summary: 'Preview gram-weighted taste, flavours, calories and difference from the customer profile without saving',
    description: 'Session supplies customer/storefront. Use 2–30 unique product IDs, exactly one base, and positive grams. Each ingredient must be published in the session storefront.',
    requestBody: request({ ...recipe, example: { name: 'My caramel mix', items: [
      { productId: 'PRODUCT_ID_A', grams: 70, isBase: true }, { productId: 'PRODUCT_ID_B', grams: 30, isBase: false },
    ] } }), responses: { ...responses, '200': { description: 'Calculation only; no recipe or order is created.', content: { 'application/json': { schema: { $ref: '#/components/schemas/FusionCalculation' } } } } },
  } },
  '/api/me/creations/{id}': {
    get: { security, summary: 'Reopen an owned recipe', parameters: [path('id')], responses },
    put: { security, summary: 'Replace an owned recipe and recalculate its profile', parameters: [path('id')], requestBody: request(recipe), responses },
    delete: { security, summary: 'Delete an owned recipe and its ingredients', parameters: [path('id')], responses: { ...responses, '204': { description: 'Recipe deleted; no response body' } } },
  },
  '/api/admin/storefronts': { post: { ...admin('upsert storefront and additive ERP brand/group selectors'), requestBody: request({ type: 'object', required: ['slug','name'], properties: { slug: id, name: { type: 'string' }, isActive: { type: 'boolean' }, legacyBrandIds: { type: 'array', items: { type: 'integer' } }, legacyProductGroupIds: { type: 'array', items: { type: 'integer' } } } }), responses: { ...responses, '201': json('Storefront saved') } } },
  '/api/admin/products': { put: { ...admin('upsert curated ERP product taste/flavour facts'), requestBody: request(productFacts) } },
  '/api/admin/products/{id}/description': { patch: { ...admin('update only an ERP-linked product description', [path('id')]), requestBody: request({
    type: 'object', required: ['description'], additionalProperties: false, properties: { description: { type: 'string', nullable: true, maxLength: 4000 } },
    example: { description: 'Crunchy popcorn with caramel coating.' },
  }) } },
  '/api/admin/erp/products': { get: { ...admin('read unique active ERP master IDs for catalogue onboarding'), parameters: [
    { name: 'packId', in: 'query', description: 'Filter by tbl_Product_Master.Pack_Id.', schema: { type: 'integer', minimum: 1, maximum: 2147483647 } },
    { name: 'posBrandId', in: 'query', description: 'Filter by tbl_Product_Master.Pos_Brand_Id (distinct from Brand).', schema: { type: 'integer', minimum: 1, maximum: 2147483647 } },
    { name: 'brandId', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 2147483647 } },
    { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 } },
    { name: 'cursor', in: 'query', schema: { type: 'string', pattern: '^[1-9]\\d{0,18}$' }, description: 'Previous response nextCursor (string ERP product ID).' },
  ] } },
  '/api/admin/orders': { get: { ...admin('list customer orders in one storefront'), parameters: [storefront,
    { name: 'userId', in: 'query', schema: id }, { name: 'status', in: 'query', schema: { type: 'string', enum: ['ERP_PENDING', 'PLACED', 'COMPLETED', 'CANCELLED'] } }, ...pagination,
  ] } },
  '/api/admin/orders/{id}': { get: { ...admin('read order items, components, reviews and ERP links', [path('id'), storefront]) } },
  '/api/admin/storefronts/{storefrontId}/products/{productId}': { put: { ...admin('upsert product publication and price override', [path('storefrontId'),path('productId')]), requestBody: request({ type: 'object', required: ['slug'], properties: { slug: id, isPublished: { type: 'boolean' }, priceOverride: { type: 'string', nullable: true, pattern: '^\\d{1,16}(?:\\.\\d{1,2})?$' }, displayOrder: { type: 'integer', minimum: 0 } } }) } },
  '/api/admin/storefronts/{storefrontId}/combos': { put: { ...admin('upsert one-price combo and product components', [path('storefrontId')]), requestBody: request(comboFacts) } },
  '/api/admin/storefronts/{storefrontId}/domains': { put: { ...admin('attest verified hostname ownership and configure login routing', [path('storefrontId')]), requestBody: request({ type: 'object', required: ['hostname','isActive','ownershipVerified'], properties: { hostname: { type: 'string' }, isActive: { type: 'boolean' }, ownershipVerified: { type: 'boolean' } } }) } },
  '/api/admin/outbox': { get: { ...admin('list at most 100 tasks without private payloads'), parameters: [{ name: 'state', in: 'query', schema: { type: 'string', enum: ['PENDING','PROCESSING','COMPLETED','DEAD'], default: 'DEAD' } }] } },
  '/api/admin/outbox/{id}/retry': { post: { ...admin('retry a dead task after investigating ERP status; ERP order-ID deduplication is mandatory', [path('id')]), responses: { ...responses, '202': json('Retry queued') } } },
  '/api/admin/orders/{id}/status': { patch: { ...admin('confirm completed or cancelled ERP status for a fully linked PLACED order', [path('id')]), requestBody: request({ type: 'object', required: ['status','erpStatusConfirmed'], additionalProperties: false, properties: { status: { type: 'string', enum: ['COMPLETED','CANCELLED'] }, erpStatusConfirmed: { type: 'boolean', enum: [true] } } }) } },
};
