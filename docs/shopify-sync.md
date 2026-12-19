# Shopify → Nkadai ERP order sync

All Shopify orders belong to Nkadai. Credentials are backend `.env` values only.
The integration does not modify React or write directly into legacy ERP sales tables.

## Swagger administration

Open `/docs` and use **Authorize → shopifyAdmin** with the backend `ADMIN_API_TOKEN` (at least 32 characters). These APIs require administrator authentication, including customer reads. Never use a Shopify client secret or Shopify access token in Swagger. Restart/rebuild the running backend to load newly added routes.

All routes below start with `/api/admin/shopify` and call only the configured Shopify store. List responses contain `nodes` and `pageInfo`. Send `first` (1–100, default 25), then `after=pageInfo.endCursor` to continue while `hasNextPage` is true. Searchable lists accept Shopify's `query` syntax. IDs accept either numeric strings or URL-encoded Shopify GIDs and preserve large IDs exactly.

| API | Available details |
| --- | --- |
| `GET /products`, `/products/{id}` | Descriptions, vendor, type, status, tags, options, featured image, price range, SEO |
| `GET /products/{id}/variants`, `/images`, `/media`, `/metafields` | Paginated related details, including video/model sources |
| `GET /variants`, `/variants/{id}`, `/variants/{id}/metafields` | SKU, barcode, pricing, inventory quantity/policy, options, image, inventory item ID |
| `GET /collections`, `/collections/{id}` | Collection description, image, sort order, SEO |
| `GET /collections/{id}/products`, `/metafields` | Collection contents and custom data |
| `GET /customers`, `/customers/{id}` | Contact details, default address, tags, notes, order count, amount spent |
| `GET /customers/{id}/addresses`, `/orders`, `/metafields` | Additional addresses, order history and custom data |
| `GET /orders`, `/orders/{id}` | Statuses, customer, addresses, money totals, discounts, taxes, shipping |
| `GET /orders/{id}/line-items`, `/fulfillment-orders`, `/metafields` | Purchased items, fulfillment order statuses/assigned locations and custom data |
| `GET /inventory-items`, `/inventory-items/{id}`, `/inventory-items/{id}/levels` | SKU, tracking, unit cost, weight and stock quantities per location |
| `GET /locations`, `/locations/{id}` | Location address and fulfillment settings |
| `GET /shop`, `/connection` | Store details, connection check and granted scopes; no credentials returned |
| `GET /webhooks`, `POST /webhooks/register` | Inspect subscriptions and register the configured four topics |
| `GET /sync/status`, `/sync/orders/{id}` | Queue counts and individual order sync status |
| `POST /sync/orders/{id}`, `/sync/retry-dead` | Queue one accessible order or retry dead rows |
| `POST /sync/backfill` | Queue one historical page; repeat with the returned cursor until complete |

Catalogue and customer APIs read Shopify data; they do not import those records into ERP or edit the Shopify catalogue. Product writes would require `write_products`, and customer writes would require `write_customers`, neither of which was provided. Inventory/location endpoints document additional `read_inventory`/`read_locations` access. Shopify may permit certain inventory fields through `read_products`; field-level permissions and product-cost access still apply. Protected customer data access and fulfillment type scopes also apply. Missing access returns 403; Shopify token failures return 502 with a safe error code. Each operation documents its scope requirements.

For HTTP backfill, send `{"first":25}` to `/sync/backfill`, then `{"first":25,"after":"RETURNED_END_CURSOR"}` for subsequent pages. A 202 response confirms queueing only. The existing supervised worker must deliver orders to ERP. The CLI remains available for a complete multi-page backfill.

## Deployment

1. Set `SHOPIFY_SHOP`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, and `SHOPIFY_API_VERSION=2026-10` in the backend environment. Install the app in the store, in the same Shopify organization. Grant `read_orders`, `read_all_orders`, and access to customer data used by the order query. `npm run shopify:check` verifies token acquisition and historical order scopes without displaying credentials.
2. Deploy the additive migration using `npm run db:deploy` and regenerate Prisma using `npm run prisma:generate`. This adds only `tbl_ec_shopify_order_sync`; it does not alter legacy tables. Existing unapplied migrations must also be reviewed before deploying them.
3. Build and run the API using the existing Docker/SSH infrastructure. Terminate TLS at the production reverse proxy. Route `POST /webhooks/shopify/orders` directly to Node, preserving the original body. Do not apply customer login or redirect the route. The endpoint deliberately has no GET success page; verify using a signed POST and a durable database row.
4. Set `SHOPIFY_WEBHOOK_URL=https://YOUR_HOST/webhooks/shopify/orders`. Set the app's webhook API version to `2026-10` in Shopify Dev Dashboard; the GraphQL request version does not set the webhook payload version.
5. Run `npm run shopify:register`. It registers `orders/create`, `orders/updated`, `orders/cancelled`, and `orders/paid`, checking existing subscriptions first. It leaves other URLs/subscriptions untouched. Reconcile obsolete URLs manually if migrating hosts.
6. Implement/configure the ERP upsert endpoint below, set `SHOPIFY_ERP_UPSERT_URL` and `SHOPIFY_ERP_TOKEN`, and run `npm run shopify:worker:start` as a separate supervised service from the built image. Multiple replicas can share the inbox with fenced leases. The existing ecommerce ERP worker has a different contract and remains separate.
7. Run `npm run shopify:backfill` from a checkout with development dependencies and database access. All historical, cancelled and closed orders are paginated into the same durable queue. Reruns are safe. This queues work; the worker must run to deliver it to ERP. Check `npm run shopify:status`; after fixing failures, use `npm run shopify:retry-dead` to retry dead rows.

## ERP upsert contract (required adapter)

`POST SHOPIFY_ERP_UPSERT_URL`, HTTPS, bearer `SHOPIFY_ERP_TOKEN`.

```json
{
  "source": "shopify",
  "storefront": "nkadai",
  "shop": "1qbkbr-ik.myshopify.com",
  "orderId": "gid://shopify/Order/123",
  "sourceUpdatedAt": "2026-12-17T10:00:00Z",
  "order": { "id": "gid://shopify/Order/123", "lineItems": { "nodes": [] } }
}
```

`order` is the current GraphQL order snapshot: customer, addresses, statuses, amounts/currencies and all paginated line items, including SKU, product and variant IDs. Money stays a decimal string. Missing fields, protected customer data restrictions, inaccessible orders and Shopify failures stop delivery and retry; they never create a partial ERP order. The sample above illustrates the envelope, not a complete order.

The adapter MUST transactionally upsert by `(shop, orderId)` with a unique database constraint, ignore older `sourceUpdatedAt` revisions, replace/reconcile line items and handle paid/cancelled states according to ERP business rules. Map Shopify products/variants/SKUs to real ERP stock IDs; never invent ERP IDs. Preserve Shopify's totals, tax, discounts, shipping and currency under confirmed ERP accounting rules.

`Idempotency-Key` contains shop, numeric order ID and source update timestamp. Persist that key and the order upsert in the same transaction; replay returns the same receipt. A changed order has a new key but still updates the same `(shop, orderId)` ERP row. Return HTTP 2xx and `{"orderId":"gid://shopify/Order/123","persisted":true}` only after durable commit. An accepted/pending response is insufficient. This adapter is necessary to complete ERP sales-table synchronization; an inbox row alone is not an ERP sale.

## Reliability and operations

Tokens are cached server-side, renewed with the client credentials grant five minutes before expiry on the next API request, and reacquired after a 401. No refresh token is used for this grant. Concurrent requests share token acquisition. Tokens are never logged or written into React.

HMAC uses constant-time comparison of SHA-256 over the unmodified request bytes, before JSON parsing. The configured shop and four topics are enforced. The exact string GID avoids JavaScript integer precision loss. The handler acknowledges only a committed inbox write and performs no Shopify/ERP network calls before replying.

The inbox primary key coalesces duplicate deliveries. A monotonic revision and lease preserve events arriving while the worker is busy. Each delivery fetches the latest order, so out-of-order webhook payloads cannot restore stale state. A changed order during line pagination retries rather than sending a mixed snapshot. ERP idempotency and revision checks remain mandatory because network timeouts can replay committed writes.

Workers retry with backoff and retain dead rows after 12 failed attempts for manual recovery. Monitor queue depth, DEAD rows and lease age in SQL/`shopify:status`, and supervise API/worker restarts. Snapshot JSON contains customer data: restrict database access and apply your retention policy. Backfill reruns can be used for reconciliation after missed webhooks; no periodic reconciliation scheduler is configured here.
