# Nkadai backend v2: implementation and operations

## Current implementation

The API is a modular Node/Express application using Prisma and SQL Server. Customer identity, session ownership, taste calculations and existing ERP tables are preserved. New functionality adds curated catalogue administration, brand preferences, recipe editing, subtotal quotes, idempotent order requests and a transactional outbox.

There are now 27 Prisma-managed `tbl_ec_*` tables: the original 23, plus `tbl_ec_customer_preferences`, `tbl_ec_checkout_quotes`, `tbl_ec_order_submissions` and `tbl_ec_outbox_tasks`. Migrations only create/constrain/index these extension tables; existing ERP tables are not redesigned.

```mermaid
flowchart LR
  Client --> Edge[HTTPS load balancer / edge rate limits]
  Edge --> API[Stateless Node API replicas]
  API --> Cache[Bounded per-process read caches]
  API --> DB[(SQL Server / ec tables and existing ERP)]
  API --> Outbox[Transactional outbox in SQL Server]
  Outbox --> Worker[Separate leased worker replicas]
  Worker --> Gateway[Idempotent ERP gateway]
  Gateway --> ERP[Existing WhatsApp header and stock transaction]
```

`src/modules` contains catalogue, accounts, profiles, reviews, fusions and orders. HTTP contracts are validated with Zod; business operations live in services. `src/platform` provides configuration, structured errors, bounded caches, HTTP admission control, pagination, response-size bounds and transaction retries. `src/worker.ts` is a separate executable; API processes never run the ERP retry loop.

## Capacity and protection

Ten lakh requests means 1,000,000 requests. The time window matters:

| Volume | Average request rate, before burst allowance |
| --- | --- |
| 1,000,000 per day | 11.57 requests/second |
| 1,000,000 per hour | 277.78 requests/second |
| 1,000,000 per minute | 16,666.67 requests/second |
| 1,000,000 concurrent connections | Separate connection, memory, network and database capacity problem |

No source-code change can guarantee zero failed requests at arbitrary traffic or during a database/provider outage. Excess traffic receives a deliberate 503 with Retry-After rather than waiting in an unbounded in-memory queue. Clients should retry safe reads with exponential backoff and jitter. Order submission retries MUST reuse the same Idempotency-Key and body. Do not treat 202 as a confirmed sale or paid order.

Implemented limits and controls:

- API requests in flight: default 200 per process; configurable. Liveness and readiness remain separate from the API admission gate.
- SQL pool: default maximum 20 connections per process, acquisition wait 5 seconds, connection timeout 5 seconds, query request timeout 10 seconds. Explicit equivalent connection-string parameters take precedence. Size the TOTAL across API and worker replicas to the database's measured capacity.
- Interactive transaction defaults: max wait 5 seconds, execution timeout 15 seconds. Only database-aborted P2034 transactions are automatically retried; arbitrary writes and network failures are not blindly retried.
- JSON request bodies: 64 KiB. Checkout has at most 30 selected cart lines, 100 underlying billing rows and 512 KiB of serialized line snapshots. ERP receipt bodies are limited to 256 KiB.
- Product/combo pages: at most 100; default 30. List responses now contain items, nextCursor and message (see the ERP parameter guide); read response.items in clients. Follow nextCursor or X-Next-Cursor even when filtered results make a page empty. Publication is not a real-time stock guarantee.
- Customer order/recipe lists: at most 100; default 20. Use nextCursor. Legacy page pagination is capped at 100 pages to avoid extreme database offsets.
- Public catalogue cache: bounded to 200 keys and 32 MiB of serialized payloads per process, at most 512 KiB per entry, default ten-second TTL. Simultaneous loads for the same key share one database load.
- Profile cache: up to 1,000 keys and 32 MiB serialized payloads, five-second TTL. Review histories are aggregated in batches of 200, rather than materialized all at once. Very large histories still require SQL work; cold-cache latency must be measured.
- Authentication is always checked against current database state; customer sessions are not served from the read cache. Cache memory accounting measures serialized payload size, not total JavaScript object overhead or promises.
- Catalogue/profile changes invalidate this process's cache. Other replicas can serve values until TTL expiry. No Redis invalidation or distributed cache is claimed. Checkout always revalidates current catalogue/ERP prices and does not use read caches.
- OTP limits remain database-backed and shared across replicas: one/minute and five/hour per store/phone; twenty/hour per store/IP; five verification attempts and five-minute expiry.
- Request IDs, fixed-cardinality process counters and administrator-only metrics expose traffic/errors without logging phone numbers, addresses, OTPs, tokens or SQL arguments.
- SIGTERM/SIGINT stop new API work, let HTTP requests drain, close idle connections, then disconnect Prisma. HTTP headers/body/keep-alive timeouts are explicit.

Deploy trusted reverse-proxy limits for connection counts, request rates, header/body delivery and public abuse protection. Express does not trust arbitrary forwarded-host/IP headers. A socket disconnect is not cancellation of an already-started SQL transaction. Monitor pool waiting, query latency, CPU, event-loop latency, memory, retry counts and queue lag; tune replicas and limits using actual mixed workload results.

## Database creation and repeatable seeds

Run from Nkadai_backend with Node 24 or later. Configure the intended database in .env; existing credentials are not changed by these commands.

```powershell
npm ci
npm run prisma:generate
npm run db:status
npm run seed:check
# After confirming the target database and reviewing the additive migrations:
npm run db:deploy
npm run db:seed
npm run db:status
npm run build
npm start
```

The migration files are `202612150001_initial` and `202612150002_scalable_orders_preferences`. Never use `prisma db push` or `migrate dev` against the shared ERP database. A database with existing ec tables but no matching migration history needs an explicit baseline/reconciliation; migrate deploy is not a drift repair tool. Prisma generates the client without connecting to the database.

Default seeding upserts four reference flavours and three disabled storefronts: nkadai, mobite and cerelia. Existing configured storefronts are preserved by default seeding. Operational tables such as sessions, OTPs, quotes, purchases, reviews and outbox tasks are populated by their APIs, not with fabricated customer records.

For curated real product data:

```powershell
# Populate this file with confirmed product IDs and facts before executing it.
$env:SEED_MANIFEST='prisma/seed.production.json'
npm run seed:check -- prisma/seed.production.json
npm run db:seed
```

The format is demonstrated in prisma/seed.example.json and validated by src/modules/catalog/contracts.ts. Order is storefronts, profiles, listings, then combos. Profile seeding requires exactly one active matching Product_Id in the existing master; it never creates ERP products or changes tbl_Users. Listing references use storefront/product slugs; combo items use actual ec product IDs returned after profile creation. Run in two passes if these IDs are not yet known. Each entity operation is transactional and repeatable; an entire large manifest is not one transaction. A partial failure can be corrected and rerun. Explicit manifest storefront settings update that storefront, while reference seeding alone preserves existing settings.

Verify hostname ownership and activate the storefront/domain through the administrator API. OTP login will fail for an unknown, unverified or inactive hostname. Configure Askeva or the WhatsApp HTTPS gateway separately. No provider messages or live ERP purchases are generated by seeding.

## API endpoints

Interactive OpenAPI documentation is at /docs and /openapi.json. Customer endpoints require Authorization: Bearer followed by the verified session token. Administrator endpoints require the separate ADMIN_API_TOKEN, at least 32 characters, never distributed to customer browsers.

| Method | Endpoint | Behavior |
| --- | --- | --- |
| POST | /api/auth/otp/request | Send WhatsApp login challenge through configured gateway |
| POST | /api/auth/otp/verify | Verify once, create/find customer, rotate session |
| POST | /api/auth/logout | Revoke current session |
| GET / PATCH | /api/me | Read account / update display name |
| GET | /api/me/profile | Review-weighted storefront profile |
| GET / PATCH | /api/me/profiles/:brandId | Calculated brand estimate and separately entered preferences |
| GET | /api/products | Published individual products with current selling-price source |
| GET | /api/combos | Published single-price bundles and gram-weighted nutrition |
| PUT | /api/order-items/:id/review | Review a completed owned ERP-linked purchase; legacy query scope must match session |
| POST | /api/fusions/preview | Calculate existing fusion body without saving |
| POST | /api/fusions | Compatibility recipe creation with session scope validation |
| GET / POST | /api/me/creations | List / save session-owned recipes |
| GET / PUT | /api/me/creations/:id | Reopen / replace owned recipe |
| POST | /api/checkout/quotes | Persist five-minute subtotal quote from server prices |
| GET / POST | /api/me/orders | List purchases / durably submit a quote for ERP processing |
| GET | /api/me/orders/:id | Owned order status and purchased contents |
| POST | /api/admin/storefronts | Upsert store and additive brand/group selectors |
| PUT | /api/admin/products | Upsert curated taste/flavour extension for a real ERP product |
| PUT | /api/admin/storefronts/:storefrontId/products/:productId | Set listing, publication and optional price override |
| PUT | /api/admin/storefronts/:storefrontId/combos | Upsert a priced combo and its distinct component products |
| PUT | /api/admin/storefronts/:storefrontId/domains | Explicit administrator domain-ownership attestation and routing |
| GET | /api/admin/outbox | Inspect at most 100 task summaries; defaults to DEAD |
| POST | /api/admin/outbox/:id/retry | Requeue a dead task after reconciliation |
| PATCH | /api/admin/orders/:id/status | Mark PLACED order COMPLETED/CANCELLED only after ERP status confirmation |
| GET | /health | Process liveness only |
| GET | /ready | Database readiness; 503 during unavailability/draining |
| GET | /metrics | Administrator-only process metrics |

Brand IDs are the existing numeric ERP Brand_Id values configured for the storefront. Mixed-brand combos contribute to the overall storefront profile, but contribute to an individual brand profile only when every component belongs to that brand. Explicit healthNotes are stored as customer text; no medical inference or automatic ingredient optimization is implemented.

### Purchase request example

Create a quote:

```json
{"lines":[{"kind":"PRODUCT","productId":"EC_PRODUCT_ID","quantity":2},{"kind":"COMBO","comboId":"EC_COMBO_ID","quantity":1}]}
```

Submit it to POST /api/me/orders with an Idempotency-Key such as a new UUID, and this body:

```json
{"quoteId":"RETURNED_QUOTE_ID","shippingAddress":"The customer-confirmed delivery address"}
```

The response is 202 with status ERP_PENDING. An identical retry returns the same order; different input with the same key is 409. Reusing the quote for another request key is also rejected. Snapshot prices/contents are revalidated before submission. Concurrent catalogue changes after this check remain the ERP gateway's final validation responsibility. All purchased item snapshots, submission identity and outbox payload are committed together.

### ERP adapter and worker

Configure ERP_GATEWAY_URL to an internal HTTPS endpoint and ERP_GATEWAY_TOKEN before starting `npm run worker` or `npm run worker:start` after building. Run workers as separate supervised processes. Each worker handles one task at a time; scale worker replicas according to ERP/database capacity. Do not start a worker before migrations and the ERP gateway are ready.

The worker POSTs its immutable JSON payload with Authorization Bearer and Idempotency-Key equal to the stable ecommerce order ID. The payload includes version, orderId, storefrontId, verified customer phone/name, delivery address, INR subtotal and purchased product/combo snapshots. Component quantities are per ONE combo; multiply by the parent line quantity when writing ERP stock rows.

The gateway must implement all of these rules:

1. Permanently deduplicate the ecommerce order ID. A timeout after ERP commit must return the same receipt on retry, never another header.
2. Revalidate active/unique ERP products, stock, units, rate authorization, tax/discount/expense rules, delivery data and the approved ERP customer/ledger association.
3. Allocate the ONE combo selling price across its actual product components. Never charge component retail prices again.
4. Atomically reserve stock and write the existing tbl_Sales_Whats_up_Order_Gen_Info header and tbl_Sales_Whats_up_Order_Stock_Info rows, with the established ERP numbering procedure.
5. Preserve the preorder reference through later ERP document conversion. Complete the final-price/customer-acceptance process before any charge; the quote is a subtotal and this backend does not collect payment.
6. Return success only after ERP commit, using one distinct stock S_No per requested product/component. This version does not support splitting one component into multiple ERP stock rows.

Expected response:

```json
{"legacyPreOrderId":"12345","lines":[{"orderItemId":"PURCHASED_ITEM_ID","componentId":null,"legacySNo":1},{"orderItemId":"PURCHASED_COMBO_ITEM_ID","componentId":"PURCHASED_COMPONENT_ID","legacySNo":2}]}
```

The worker verifies complete unique mappings, then atomically stores ERP links and marks the order PLACED and task COMPLETED. Leases last 60 seconds; HTTP calls time out after ten seconds. Delivery uses exponential backoff with jitter, at most eight attempts, then a visible DEAD state. ERP delivery is at least once, not an exactly-once network guarantee. Gateway deduplication is mandatory even if an operator retries a dead task. Database failure after ERP commit can leave the portal temporarily ERP_PENDING until the receipt is replayed and reconciled.

Completion is not inferred from header existence. After the actual ERP business process confirms delivery/completion or cancellation, an administrator can PATCH /api/admin/orders/:id/status with `{"status":"COMPLETED","erpStatusConfirmed":true}`. Complete line mapping is required. This attestation does not itself update or verify an unknown legacy ERP status column. Completed purchases can then be reviewed.

No production ERP adapter, Shopify SSO/cart handoff, payments, offers or wallets are claimed. These require actual external credentials and business rules.

## Load-test procedure and evidence

The included runner sends bounded concurrent HTTP requests, records status counts, transport errors, throughput and p50/p95/p99 latency, and writes load-results/latest.json. It defaults to localhost. Remote targets require ALLOW_REMOTE_LOAD_TEST=1 and authorization. Never include a private token or URL query secrets in shared reports.

```powershell
# Run against a separate locally started API process.
$env:TOTAL_REQUESTS='1000000'
$env:CONCURRENCY='100'
$env:LOAD_TEST_URL='http://127.0.0.1:3000/health'
npm run load:test

# Then test actual catalogue and authenticated profile reads against staging:
$env:LOAD_TEST_URL='http://127.0.0.1:3000/api/products?storefrontId=REAL_STORE_ID&limit=30'
$env:TOTAL_REQUESTS='10000'
npm run load:test
```

Set LOAD_TEST_HOST to the verified storefront hostname and LOAD_TEST_TOKEN to a staging session token for private reads. The tool issues GET requests only, intentionally avoiding OTP sends, purchases and stock mutations. Use separate controlled staging tests for quote/order write contention, multiple replicas, ERP outages, SQL restarts and crash recovery. HTTP unit tests simulate several of these failure paths; they are not live SQL integration tests.

The million-request local test completed 1,000,000 health-only requests at 100 concurrent clients in 218.313 seconds with zero HTTP/network errors: approximately 4,580.58 requests/second, p50 20.671 ms, p95 29.903 ms and p99 44.543 ms. The full scoped result is in docs/load-test-results.json.

The first local smoke test completed 10,000 health-only requests with 100 concurrent clients, no errors, approximately 3,742 requests/second, p95 43.903 ms, on Node v22.23.5. This is a local liveness benchmark with no database work and is NOT a production or million-concurrent-user capacity claim. Production requires Node 24+, a confirmed traffic window, real staging data, deployment sizing and end-to-end load/failure tests. TLS certificate validation blocked the configured database connection during implementation, so migrations, seeds and live database load results remain pending.

## Deployment and retention

Use at least two API replicas behind an HTTPS load balancer, readiness-based routing, rolling deployment, resource limits and a disruption budget. infra/k8s/api.yaml supplies a starting deployment/HPA template, not measured sizing. Supply secrets through the platform secret manager. The image must contain the generated client and compiled worker. Run migrations once as a release operation before switching application traffic, not concurrently from every replica.

Keep completed order/submission identities for the required audit/idempotency period. Define retention for OTP requests, revoked sessions, expired unused quotes and delivered outbox payloads, which contain delivery PII. Dead tasks need alerts and reconciliation; do not delete or silently discard them. Back up SQL Server, test restore/failover, and document provider and ERP outage procedures.

Primary configuration references: [Prisma SQL Server pool configuration](https://docs.prisma.io/docs/orm/v7/prisma-client/setup-and-configuration/databases-connections/connection-pool), [Node HTTP server lifecycle/timeouts](https://nodejs.org/api/http.html). Existing table/calculation details remain in database-design.md and account-portal.md; this v2 guide supersedes their earlier statements that admin APIs, quotes and order submission are unimplemented.
