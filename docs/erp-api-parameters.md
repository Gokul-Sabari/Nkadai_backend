# Nkadai ERP API parameter guide

This guide covers the normal ERP-backed APIs for product descriptions, taste and flavour facts, fusion calculations, customer accounts, reviews and orders. Shopify is outside this workflow. Use Swagger at `http://localhost:3000/docs`, the [OpenAPI export](erp-openapi.json), or the [Postman collection](nkadai-erp.postman_collection.json).

## Start here

Run commands from `Nkadai_backend` with Node 24 or newer:

```powershell
npm run prisma:generate
npm run db:deploy
npm run dev
```

The description migration adds a nullable `description` column to `tbl_ec_product_profiles`. No ERP master or Shopify product table is changed. `description` is ecommerce text, not a new field in `tbl_Product_Master`.

1. Use the backend `.env` `ADMIN_API_TOKEN` under Swagger **Authorize → adminAuth** for `/api/admin/*` and `/metrics`. Paste only the token value. These operations are for administrators, not customer frontend calls.
2. Call `GET /api/admin/erp/products` to find real active ERP product IDs. Configure the Nkadai storefront and its product profiles/listings using the admin requests below.
3. Call `GET /api/storefronts?slug=nkadai` and retain `items[0].id` as `storefrontId`. Call `GET /api/products?storefrontId=...` to get ecommerce product IDs for recipes and checkout. The exported Postman discovery request automatically saves the first returned store ID into its collection variable. In Swagger, paste the actual ID; Swagger does not substitute `{{storefrontId}}`.
4. Configure an active, verified storefront domain for the hostname used by the customer API. For local testing, an administrator can attest the local hostname `localhost`; requests to `127.0.0.1` use a different hostname. Preserve the same hostname throughout OTP request, verify, and customer API calls.
5. Request/verify a real WhatsApp OTP, then use the returned `token` under Swagger **Authorize → bearerAuth**. Customer identity and storefront come from this session. An admin token cannot stand in for a customer token.
6. Preview/save a recipe or request a checkout quote, then submit an order using the quote ID and an idempotency key. A saved fusion is not itself an orderable product; checkout accepts published products and merchant combos.

Examples below use illustrative values and placeholders; they do not represent seeded products or customers. Replace every `PRODUCT_ID_A`, `STOREFRONT_ID`, etc. with an ID returned by your APIs. The Postman collection uses variables such as `{{productId}}`; set both productId and productId2 to distinct published products before trying a recipe. Its example prices/taste scores are examples to replace with confirmed product facts, not measured nutrition.

## Parameter and authorization rules

| Where | How to pass it | Example |
| --- | --- | --- |
| Path | Replace `{id}` in the URL; do not send the braces | `/api/products/PRODUCT_ID_A` |
| Query | Append `?name=value`, then `&name=value`; use Swagger Parameters or Postman Params | `/api/products?storefrontId=STOREFRONT_ID&limit=30` |
| JSON body | Body → raw → JSON, `Content-Type: application/json` | `{"name":"My mix","items":[...]}` |
| Customer authorization | `Authorization: Bearer CUSTOMER_TOKEN` | Token from `/api/auth/otp/verify` |
| Admin authorization | `Authorization: Bearer ADMIN_API_TOKEN` | Token stored only in backend `.env`/admin tools |
| Order retry identity | `Idempotency-Key: order-request-20261217-001` | 16–100 characters, letters/digits/underscore/hyphen |

| ID | Meaning and format |
| --- | --- |
| `legacyProductId` | Existing `tbl_Product_Master.Product_Id`, positive BIGINT serialized as a string; use only when onboarding product facts |
| `productId` / `/products/{id}` | Ecommerce `tbl_ec_product_profiles.id`; use in storefront publication, recipes and PRODUCT checkout lines |
| `storefrontId` | Nkadai `tbl_ec_storefronts.id`, not the string slug `nkadai` |
| `brandId` / `legacyBrandId` | Existing numeric ERP brand ID; configure it on the storefront before brand preferences |
| `comboId` | Ecommerce merchant combo ID returned by the combo APIs |
| `quoteId`, order `id`, `orderItemId`, fusion `id`, task `id` | Use the corresponding API response; these are distinct identifiers |

Taste and flavour scores are JSON numbers from 0 to 10. Review stars are integers from 1 to 5. Grams are positive JSON numbers, at most 100000. Money inputs are nonnegative decimal strings (for example `"149.00"`), at most two decimal places. Booleans must be JSON `true`/`false`, not quoted strings. Required IDs are strings up to 100 characters unless otherwise noted. ERP BIGINT IDs stay strings to avoid JavaScript precision loss.

## Endpoint reference

`Public` means no token; `Customer` means bearerAuth; `Admin` means adminAuth. All JSON requests use the fields and examples in the sections below. A dash means no body is needed.

| Method and URL | Auth | Path/query parameters | Body |
| --- | --- | --- | --- |
| `GET /health` | Public | — | — |
| `GET /ready` | Public | — | — |
| `GET /metrics` | Admin | — | — |
| `GET /api/storefronts` | Public | Optional `slug`, `limit`, `cursor` | — |
| `GET /api/products` | Public | Required `storefrontId`; optional `limit`, `cursor` | — |
| `GET /api/products/{id}` | Public | Product `id`; required `storefrontId` | — |
| `GET /api/flavours` | Public | Required `storefrontId`; optional `limit`, `cursor` | — |
| `GET /api/combos` | Public | Required `storefrontId`; optional `limit`, `cursor` | — |
| `GET /api/combos/{id}` | Public | Combo `id`; required `storefrontId` | — |
| `POST /api/auth/otp/request` | Public | Request hostname selects storefront | `phone` |
| `POST /api/auth/otp/verify` | Public | Same hostname | `requestId`, `code` |
| `POST /api/auth/logout` | Customer | — | — |
| `GET /api/me` | Customer | — | — |
| `PATCH /api/me` | Customer | — | `name` |
| `GET /api/me/profile` | Customer | — | — |
| `GET /api/me/profiles/{brandId}` | Customer | Numeric ERP `brandId` | — |
| `PATCH /api/me/profiles/{brandId}` | Customer | Numeric ERP `brandId` | Taste fields and/or `healthNotes` |
| `POST /api/me/creations/preview` | Customer | — | `name`, `items` |
| `GET /api/me/creations` | Customer | Optional `limit`, `page`, `cursor` | — |
| `POST /api/me/creations` | Customer | — | `name`, `items` |
| `GET /api/me/creations/{id}` | Customer | Fusion `id` | — |
| `PUT /api/me/creations/{id}` | Customer | Fusion `id` | Complete replacement `name`, `items` |
| `DELETE /api/me/creations/{id}` | Customer | Fusion `id` | — |
| `POST /api/checkout/quotes` | Customer | — | `lines` |
| `GET /api/me/orders` | Customer | Optional `limit`, `page`, `cursor` | — |
| `POST /api/me/orders` | Customer | Required `Idempotency-Key` header | `quoteId`, `shippingAddress` |
| `GET /api/me/orders/{id}` | Customer | Order `id` | — |
| `PUT /api/order-items/{orderItemId}/review` | Customer | Item `id`; required query `storefrontId`, `userId` matching session | `stars`, optional `comment` |
| `GET /api/admin/erp/products` | Admin | Optional `limit`, string ERP `cursor` | — |
| `POST /api/admin/storefronts` | Admin | — | `slug`, `name`, optional activation/ERP selectors |
| `PUT /api/admin/products` | Admin | — | Complete product taste facts, optional description and flavours |
| `PATCH /api/admin/products/{id}/description` | Admin | Product `id` | `description` string or null |
| `PUT /api/admin/storefronts/{storefrontId}/products/{productId}` | Admin | Store and ecommerce product IDs | Listing fields |
| `PUT /api/admin/storefronts/{storefrontId}/combos` | Admin | Store ID | Combo and components |
| `PUT /api/admin/storefronts/{storefrontId}/domains` | Admin | Store ID | Hostname, activation and verification attestation |
| `GET /api/admin/orders` | Admin | Required `storefrontId`; optional `userId`, `status`, `limit`, `page`, `cursor` | — |
| `GET /api/admin/orders/{id}` | Admin | Order `id`; required query `storefrontId` | — |
| `PATCH /api/admin/orders/{id}/status` | Admin | Order `id` | `status`, `erpStatusConfirmed:true` |
| `GET /api/admin/outbox` | Admin | Optional `state` (default DEAD) | — |
| `POST /api/admin/outbox/{id}/retry` | Admin | Task `id` | — |

Legacy compatible routes remain: `POST /api/fusions/preview` and `POST /api/fusions` require `storefrontId`, `userId`, `name`, `items` in JSON, with IDs matching the customer session. `GET /api/users/{userId}/profile?storefrontId=...` also requires matching ownership. Prefer `/api/me/*` so the frontend does not pass customer identity. Product description is available in the normal product reads and in combo component product details, and is editable only through admin APIs.

## Catalogue onboarding and descriptions

### Find ERP products and configure Nkadai

```http
GET /api/admin/erp/products?limit=30
Authorization: Bearer ADMIN_API_TOKEN
```

Returns `{ "items": [...], "nextCursor": "123" }`. Each item includes string `legacyProductId`, ERP name/code, numeric brand/group IDs and ERP price. Missing, inactive or duplicate logical product IDs cannot be onboarded through the product writer. The endpoint performs no ERP writes.

```http
POST /api/admin/storefronts
Authorization: Bearer ADMIN_API_TOKEN
Content-Type: application/json

{
  "slug": "nkadai",
  "name": "Nkadai",
  "isActive": true,
  "legacyBrandIds": [10, 20],
  "legacyProductGroupIds": [5]
}
```

Use real ERP brand/group IDs, or omit both arrays if you are not configuring selectors yet. This upserts a storefront and adds brand/group associations. It does not remove existing associations or automatically publish products. Activation defaults to false when omitted. Slugs use lowercase letters, digits and hyphens, at most 100 characters.

### Create or replace product facts

```http
PUT /api/admin/products
Authorization: Bearer ADMIN_API_TOKEN
Content-Type: application/json

{
  "legacyProductId": "123",
  "slug": "caramel-popcorn",
  "name": "Caramel popcorn",
  "description": "Crunchy popcorn with caramel coating.",
  "sweet": 8,
  "hot": 1,
  "salt": 2,
  "umami": 1,
  "strength": 6,
  "caloriesPer100g": 420,
  "flavours": [{ "name": "caramel", "score": 9 }]
}
```

All fields except description/flavours are required. The ERP ID must identify exactly one active ERP product. `name` is a 1–200-character ecommerce display name. `caloriesPer100g` is 0–10000. `flavours` has at most 50 unique names (1–200 characters) with 0–10 scores. PUT replaces the flavour assignments; omitting `flavours` clears them. Description accepts up to 4000 characters; omitting it preserves an existing description, and null clears it. For a new profile with no description, the value is null. Retain the response `id` as productId.

To change only the description without supplying taste facts:

```http
PATCH /api/admin/products/PRODUCT_ID_A/description
Authorization: Bearer ADMIN_API_TOKEN
Content-Type: application/json

{"description":"Updated product description."}
```

Use `{"description":null}` to clear it. The description field is required on PATCH. Changes invalidate the local catalogue cache.

### Publish a product

```http
PUT /api/admin/storefronts/STOREFRONT_ID/products/PRODUCT_ID_A
Authorization: Bearer ADMIN_API_TOKEN
Content-Type: application/json

{"slug":"caramel-popcorn","isPublished":true,"displayOrder":0,"priceOverride":"149.00"}
```

Required field: `slug`. `isPublished` defaults to false and `displayOrder` to 0 when omitted. `priceOverride:null` uses the ERP master rate; omit it to preserve the existing override. The public API requires an active storefront, a published listing and a unique active ERP product.

```http
GET /api/products?storefrontId=STOREFRONT_ID&limit=30
GET /api/products/PRODUCT_ID_A?storefrontId=STOREFRONT_ID
GET /api/flavours?storefrontId=STOREFRONT_ID
```

Product reads include ecommerce `id`, string `legacyProductId`, name, slug, nullable description, taste scores, calories, flavour assignments, `kind:"PRODUCT"`, decimal-string `price`, `currency:"INR"` and read-only `master` metadata. Unpriced products return price null and cannot produce a valid checkout quote. Storefront, product, flavour and combo lists return an object with `items`, `nextCursor`, and `message`; frontend callers must read `response.items` instead of expecting a bare array. Follow `nextCursor` or the `X-Next-Cursor` header using the `cursor` query parameter. Limit defaults to 30 (1–100). A sparse/empty page can still have a continuation cursor if some profiles were filtered out because the ERP master was invalid; follow it until null.

An empty successful list returns HTTP 200:

```json
{"items":[],"nextCursor":null,"message":"No data available."}
```

An empty filtered page with more results returns `message:"No data available on this page. Continue with nextCursor."` and a non-null nextCursor. A literal unresolved `{{storefrontId}}` returns HTTP 400 with an explanation in `issues`. An unknown or inactive ID returns HTTP 404 with `code:"STOREFRONT_NOT_FOUND"`. In Postman, set the collection variable storefrontId, or run the storefront discovery request first. In Swagger, pass the actual ID directly.

## Merchant combos

```http
PUT /api/admin/storefronts/STOREFRONT_ID/combos
Authorization: Bearer ADMIN_API_TOKEN
Content-Type: application/json

{
  "slug":"movie-mix",
  "name":"Movie mix",
  "description":"A caramel and cheese combination.",
  "price":"199.00",
  "isPublished":true,
  "items":[
    {"productId":"PRODUCT_ID_A","quantity":1,"gramsPerUnit":70,"allocationWeight":"7","displayOrder":0},
    {"productId":"PRODUCT_ID_B","quantity":1,"gramsPerUnit":30,"allocationWeight":"3","displayOrder":1}
  ]
}
```

Required top-level fields: slug, name, price, items. Description is optional/null (up to 2000 characters); imageUrl is optional/null (absolute URL, up to 1000 characters). A combo needs 2–30 unique products published in the same storefront. Each item requires productId, quantity (integer 1–100), gramsPerUnit (>0, at most 100000) and a positive decimal-string allocationWeight (up to 12 whole and 6 fractional digits). displayOrder is optional, 0–100000. The bundle price is charged once per combo; weights allocate that amount to ERP component lines, with cent rounding reconciled exactly.

Read it through `GET /api/combos?storefrontId=...` or `GET /api/combos/COMBO_ID?storefrontId=...`. Component products include descriptions and flavour facts. The `calculation` uses component quantity × gramsPerUnit as the weight.

## Customer login and profile

Configure the request hostname first:

```http
PUT /api/admin/storefronts/STOREFRONT_ID/domains
Authorization: Bearer ADMIN_API_TOKEN
Content-Type: application/json

{"hostname":"localhost","isActive":true,"ownershipVerified":true}
```

An administrator must confirm ownership before setting ownershipVerified true. Use only the lowercase hostname, without scheme, port or path. A hostname belongs to one storefront. The server uses the request hostname, not a storefront ID in the login body. Localhost is a local testing example, not a production domain.

Request a code:

```http
POST /api/auth/otp/request
Content-Type: application/json

{"phone":"+919876543210"}
```

Use your actual WhatsApp number in E.164 format (leading +, 8–15 digits). Returns 202 with `requestId`, `expiresAt`, `resendAfterSeconds`. The code expires in five minutes; wait at least 60 seconds before requesting another. Delivery requires the configured Askeva provider or HTTPS OTP gateway. A 503 does not create a usable login.

```http
POST /api/auth/otp/verify
Content-Type: application/json

{"requestId":"REQUEST_UUID_FROM_PREVIOUS_RESPONSE","code":"123456"}
```

The code is a six-digit string, including leading zeros. Use the code you actually received. A successful response returns user details, a bearer token, tokenType and expiresAt. Verification rotates the customer's prior sessions for the storefront. Never store this token in a public collection export or source control.

```http
GET /api/me
Authorization: Bearer CUSTOMER_TOKEN

PATCH /api/me
Authorization: Bearer CUSTOMER_TOKEN
Content-Type: application/json

{"name":"Customer name"}
```

Names are trimmed, 1–200 characters. `GET /api/me/profile` returns reviewCount, totalStars and calculated profile. Before any eligible reviews, profile is null; no preference is invented.

```http
PATCH /api/me/profiles/10
Authorization: Bearer CUSTOMER_TOKEN
Content-Type: application/json

{"sweet":6,"hot":2,"salt":3,"umami":4,"strength":5,"healthNotes":"Prefer a mild mix"}
```

Use a real positive ERP brand ID (maximum 2147483647) configured on the storefront. Each taste field and healthNotes is optional; null clears the corresponding explicit preference. healthNotes allows up to 2000 characters. The response separates `preferences` from `calculated`; explicit preferences do not overwrite review-weighted estimates. `GET` on the same URL reads both. The overall fusion difference currently compares against the customer's overall review-derived profile, not the explicitly entered brand preferences.

`POST /api/auth/logout` with the customer token returns 204 and revokes the session.

## Fusion preview and saved recipes

Use the same body to preview, create, or replace a recipe:

```json
{
  "name":"My caramel mix",
  "items":[
    {"productId":"PRODUCT_ID_A","grams":75,"isBase":true},
    {"productId":"PRODUCT_ID_B","grams":25,"isBase":false}
  ]
}
```

Send it to `POST /api/me/creations/preview` for calculation only, `POST /api/me/creations` to save (201), or `PUT /api/me/creations/FUSION_ID` to replace an owned recipe (200). All require the customer token. Do not pass userId/storefrontId into these bodies. Names are 1–200 characters. Use 2–30 distinct, published products with exactly one isBase true. Grams must be positive and at most 100000. isBase marks an ingredient; it does not add a hidden weighting multiplier.

Calculation example for product A with sweet=8, hot=0, salt=2, umami=2, strength=6, caloriesPer100g=400, caramel=9 and product B with sweet=2, hot=4, salt=6, umami=2, strength=2, caloriesPer100g=500, cheesy=8:

```json
{
  "totalGrams":100,
  "profile":{"sweet":6.5,"hot":1,"salt":3,"umami":2,"strength":5,"flavours":{"caramel":6.75,"cheesy":2}},
  "totalCalories":425,
  "caloriesPer100g":425,
  "percentages":[75,25],
  "differenceFromPreference":null
}
```

Preview returns the calculation directly. Save/replace returns `{"fusion":{...},"calculation":{...}}`. `GET /api/me/creations/FUSION_ID` returns the stored name/ingredient recipe; it does not recalculate. To recalculate current facts, submit those ingredients to preview. `GET /api/me/creations` returns a paginated list. `DELETE /api/me/creations/FUSION_ID` removes an owned recipe and ingredients atomically (204, empty body); other customers' recipes return 404.

Calculations:

- Taste dimension = Σ(product taste × ingredient grams) / total grams.
- Flavour score uses the same weighting; a missing flavour contributes zero.
- Serving calories = Σ(caloriesPer100g × grams / 100).
- Calories per 100 g = serving calories × 100 / total grams.
- Ingredient percentage = grams × 100 / total grams, in input order.
- Difference from preference = fusion taste minus review-derived customer taste, or null when no eligible reviews exist.
- Customer profile = Σ(review stars × purchased product/combination profile) / total stars. Only the customer's completed ERP-linked purchases contribute. A combo review contributes once using purchased component snapshots. Ordinary product reviews currently use the linked product's current taste facts.

## Checkout and order management

First create a quote:

```http
POST /api/checkout/quotes
Authorization: Bearer CUSTOMER_TOKEN
Content-Type: application/json

{
  "lines":[
    {"kind":"PRODUCT","productId":"PRODUCT_ID_A","quantity":2},
    {"kind":"COMBO","comboId":"COMBO_ID","quantity":1}
  ]
}
```

Use 1–30 lines; quantity is an integer 1–100. PRODUCT lines accept productId only, COMBO lines comboId only. No client-supplied unitPrice or totals are accepted. Maximum 100 underlying ERP billing rows per order. Response is 201 with quote `id`, lines, decimal-string subtotal, currency INR, expiresAt and `totalsStatus:"SUBTOTAL_ONLY"`. Quotes last five minutes. Stock, delivery fees, taxes and final invoice require ERP confirmation.

Submit that quote:

```http
POST /api/me/orders
Authorization: Bearer CUSTOMER_TOKEN
Idempotency-Key: order-request-20261217-001
Content-Type: application/json

{"quoteId":"QUOTE_ID","shippingAddress":"Customer name, street, city, postcode, delivery contact"}
```

shippingAddress is a trimmed string of 10–2000 characters. Reuse the same key and identical body for network retries: the first successful submission returns 202, a replay returns 200. Reusing a key with different input returns 409. A quote may be submitted once; changed catalogue facts require a fresh quote. The order, submission key and outbox task are committed together. The initial order state is ERP_PENDING. No payment is taken by this endpoint.

```http
GET /api/me/orders?limit=20
GET /api/me/orders/ORDER_ID
```

Both require the customer token and return only owned orders. Order detail includes purchased items, reviews and component name/quantity/grams details. List and saved-recipe pagination defaults to limit 20 (1–100), page 1 (1–100), returning `{ "items": [...], "nextPage": null, "nextCursor": "..." }`. Prefer cursor; do not combine a cursor with page greater than 1. Use the returned cursor unchanged. Customer order lists do not currently accept status filtering; administrator lists do.

Administrative reads:

```http
GET /api/admin/orders?storefrontId=STOREFRONT_ID&status=ERP_PENDING&limit=20
Authorization: Bearer ADMIN_API_TOKEN

GET /api/admin/orders/ORDER_ID?storefrontId=STOREFRONT_ID
Authorization: Bearer ADMIN_API_TOKEN
```

The list additionally accepts userId, page and cursor. Status is ERP_PENDING, PLACED, COMPLETED or CANCELLED. Detail includes ERP linkage IDs as strings. State flow is ERP_PENDING → PLACED after an acknowledged ERP receipt, then PLACED → COMPLETED or CANCELLED after reconciliation.

```http
PATCH /api/admin/orders/ORDER_ID/status
Authorization: Bearer ADMIN_API_TOKEN
Content-Type: application/json

{"status":"COMPLETED","erpStatusConfirmed":true}
```

Use CANCELLED only after the corresponding ERP cancellation is confirmed. This endpoint records an already-confirmed status; it does not perform an ERP cancellation or refund. It accepts only fully ERP-linked PLACED orders, or an idempotent replay of the same terminal status. It cannot mark ERP_PENDING orders completed or cancel an unconfirmed checkout. There is no customer self-service cancellation, payment or refund API in this implementation.

## Reviews

```http
PUT /api/order-items/ORDER_ITEM_ID/review?storefrontId=STOREFRONT_ID&userId=CUSTOMER_ID
Authorization: Bearer CUSTOMER_TOKEN
Content-Type: application/json

{"stars":5,"comment":"Loved the caramel flavour"}
```

Review the purchased order item ID, not the product ID. Stars are integers 1–5; comment is optional, up to 2000 characters. The customer/storefront parameters must match the session. The order must be COMPLETED with ERP linkage. Repeating the request updates that item's review rather than inserting duplicates. Profile calculations are invalidated after a successful update. A recipe preview cannot be reviewed as a purchase.

## ERP worker and retry requirements

Set backend `ERP_GATEWAY_URL` to your HTTPS adapter and `ERP_GATEWAY_TOKEN` to its private credential. Run the separate supervised worker with `npm run worker` from a development checkout or `npm run worker:start` after building. The worker sends `Idempotency-Key: ORDER_ID`; the gateway must permanently deduplicate this order ID and transactionally write the existing ERP sales tables, reconcile amounts/stock and return one mapping for each purchased product/component.

The complete request and receipt contract is in [the scalable backend guide](scalable-backend.md). Without this ERP adapter, the normal API still validates and queues order requests, but no successful ERP placement is claimed. Do not substitute a fake success endpoint.

`GET /api/admin/outbox?state=DEAD` lists at most 100 task summaries. Allowed states: PENDING, PROCESSING, COMPLETED, DEAD. After correcting the underlying ERP failure and checking for an already-committed ERP order, `POST /api/admin/outbox/TASK_ID/retry` requeues a DEAD task (202, `{"retried":true}`); unavailable/non-DEAD tasks return 404. Worker retries use backoff and retain exhausted tasks for inspection.

## Errors and practical checks

| Status/code | Meaning and action |
| --- | --- |
| 400 | Invalid fields/types, missing IDs, bad cursor, invalid grams or duplicate ingredients; use the documented schema |
| 401 UNAUTHORIZED | Admin token does not match the running backend configuration |
| 401 Login required | Missing/expired customer session or wrong/unconfigured request hostname |
| 403 | Supplied customer/storefront does not match session |
| 404 | Unpublished/inaccessible product, missing/expired quote, foreign recipe/order, inactive storefront or missing brand configuration |
| 409 | Duplicate ERP master, changed quote, reused idempotency key, invalid order transition or concurrent conflict |
| 422 | Invalid price, unsupported currency, amount overflow or oversized order |
| 429 | OTP/request capacity limit; wait before retrying |
| 503 ADMIN_DISABLED | Configure ADMIN_API_TOKEN with at least 32 characters and restart the backend |
| 503 | Database/provider unavailable, missing OTP delivery settings or request capacity exhausted; obey Retry-After if present |

An empty catalogue is a valid response when there are no published, active, ERP-linked profiles. Configure real product metadata and listings; do not insert fake ERP products to make the UI appear populated. Taste/calorie values require confirmed business data. WhatsApp delivery and ERP placement are external dependencies, so passing local/unit tests does not establish successful delivery or a completed sale.

## Regenerate importable API files

```powershell
npm run build
npm run docs:api
```

This writes a normal-API-only OpenAPI export and a Postman collection containing parameter examples and empty token variables. It does not connect to Shopify, send OTPs, place orders or export `.env`. Fill Postman variables locally, and keep the selected baseUrl hostname consistent with the configured customer domain.
