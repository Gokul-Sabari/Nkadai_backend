# express-ts-api

Normal ERP product, description, taste/flavour, fusion, profile and order APIs: [parameter guide with full request examples](docs/erp-api-parameters.md), [Postman collection](docs/nkadai-erp.postman_collection.json), and [OpenAPI export](docs/erp-openapi.json). Swagger is at `/docs`. Customer routes use `bearerAuth`; normal admin routes use `adminAuth` with backend `ADMIN_API_TOKEN`.

Shopify order integration: [configuration, deployment, backfill and required ERP upsert contract](docs/shopify-sync.md).

Current v2 implementation: [scalable backend, all APIs, additive migrations, seed procedure and ERP worker contract](docs/scalable-backend.md). New code adds brand preferences, curated catalogue administration, expiring subtotal quotes and durable idempotent order requests. ERP placement requires a configured gateway. TLS certificate validation blocked the configured database connection during implementation; migration/seed execution is pending. Earlier design notes below describe the original scope; the v2 guide is authoritative for current features.

Combo pricing: the website charges `Combo.price` once per combo. Purchased component allocations are stored separately for ERP billing and must total the charged price exactly. See [one-price combo table design and examples](docs/combo-pricing.md). The previously generated PDF predates these allocation columns; the linked design and Prisma schema are current.

## SQL Server ecommerce extension and Swagger

Use Node 24. Existing dbo.tbl_Product_Master, dbo.tbl_Users, dbo.tbl_Brand_Master and dbo.tbl_Product_Group remain unchanged. New tables all have the tbl_ec_ prefix. See the [Prisma schema](prisma/schema.prisma) and [full table design, legacy joins, storefront/domain model and OTP/session flow](docs/database-design.md).

```powershell
# Preserve an existing .env; configure it locally if absent.
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm ci
npm run dev
```

Swagger: http://localhost:3000/docs. OpenAPI: http://localhost:3000/openapi.json.

The migration is a reviewable additive script for NEW ecommerce tables only. It has NOT been deployed. Review existing migration history, new table-name collisions and legacy logical-ID uniqueness before deployment. Do not run prisma db push or prisma migrate dev against the shared ERP database: its tables are deliberately outside this managed schema. Use a DBA-reviewed additive migration or npm run db:deploy after review. Future migrations must target only tbl_ec_ tables. Generate the Prisma client after schema edits with npm run prisma:generate.

After the new tables are deployed, npm run db:seed explicitly inserts only flavour reference data. It never creates products, fake customers, orders, ERP users or ERP master rows. Storefront/catalogue onboarding requires actual legacy product IDs and curated taste data; no demo identity or catalogue is seeded.

Catalogue reads require a storefrontId query parameter. Private profile, review and fusion endpoints now require a WhatsApp-verified bearer session; any supplied userId/storefrontId must match that session. GET /api/me, /api/me/profile, /api/me/orders and /api/me/creations derive ownership from the session. See [account portal setup, provider contract, corrected calculations and remaining ERP dependencies](docs/account-portal.md). WhatsApp delivery requires a configured HTTPS gateway adapter; no provider or live checkout has been connected.

Merchant combos are single priced catalogue items composed of multiple products. `GET /api/combos?storefrontId=YOUR_STORE_ID` lists published bundles with their components and calculated nutrition; ordinary products remain at `/api/products`. Orders support either a single product or a combo on each line. Purchased combo components and taste/flavour snapshots belong in `tbl_ec_order_item_components`; checkout must capture these atomically. A whole-combo review counts once using those snapshots. Combo administration, checkout and stock reservation are not implemented. See the combo section in the design document.

Placed orders MUST reuse `tbl_Sales_Whats_up_Order_Gen_Info` and `tbl_Sales_Whats_up_Order_Stock_Info`. New `tbl_ec_order_erp_links` and `tbl_ec_order_erp_line_links` associate store/customer/combo records with those existing sales records. Expense detail/master tables are optional and used only for applicable charges or discounts. Combo sales expand to actual ERP component stock rows. No ERP tables were changed and no sales records were inserted. The placement transaction/ERP numbering and totals reconciliation still need implementation; the [overall connectivity diagram](docs/database-connectivity.md) and design document describe the required flow.

Optional local database: docker compose up -d db, then create nkadai using sqlcmd before deploying the reviewed migration. Docker is unnecessary for an existing SQL Server installation. The runtime image omits the Prisma CLI, so deploy migrations separately from a checkout with development dependencies. Local TLS can use a self-signed certificate with an explicit trust setting; production should use a trusted certificate. Never commit credentials.

## Run locally
    npm ci
    npm run dev      # http://localhost:3000/health

## Branches
`feature/*` -> `dev` -> `test` -> `production`. Urgent fixes: `hotfix/*` from `production` -> `production`, then merge `production` back into `dev`.

Squash feature PRs into `dev`. Use a merge commit between `dev`, `test` and `production`.

## First push
    git init -b production
    git add .
    git commit -m "chore: initial setup"
    git remote add origin https://github.com/<user>/<repo>.git
    git push -u origin production
    git push origin production:test production:dev

Then set `dev` as the default branch in repository settings.

## CI/CD
- Pull requests: promotion path check, lint, typecheck, test, build, Docker smoke test.
- Pushes to `dev`, `test`, `production`: CI, publish image to GHCR, deploy.

## Docker
    docker compose up --build

## Deploy setup
1. Create environments `dev`, `test`, `production` in Settings > Environments.
2. In each, add secrets `SSH_HOST`, `SSH_USER`, `SSH_KEY`, `SSH_KNOWN_HOSTS` and variable `APP_PORT` (different per environment on a shared server, e.g. 3001, 3002, 3000).
3. Log the server in to `ghcr.io` if the image is private.
4. Add the repository variable `DEPLOY_ENABLED=true`.

### Product master catalogue

`GET /api/products` reads active products directly from `dbo.tbl_Product_Master`, without login, storefront selection, ecommerce profiles or publication setup. Use `?brandId=7&limit=30` to browse a brand and pass the returned `nextCursor` for the next page. Responses include product code, name, ERP rate, brand and product group IDs/names. Duplicate master product IDs are omitted. Prices and BIGINT IDs are strings.

`GET /api/products/123` opens the ERP product with `Product_Id=123`. These IDs identify ERP products; checkout and recipes still require published ecommerce product IDs. Combos and flavours continue to use the single active shop automatically.

Product list and numeric detail responses now include **every original `tbl_Product_Master` column**, preserving SQL column names, alongside the existing aliases. LEFT JOIN mappings:

- `Pack_Id` ? `tbl_Pack_Master.Pack_Id`: `packName`, `packCompanyId`.
- `Pos_Brand_Id` ? `tbl_POS_Brand.POS_Brand_Id`: `posBrandName`.
- Existing brand and product group names remain included.

Use `GET /api/products?brandId=7&packId=2&posBrandId=3&limit=30`. Filters are optional and combine with AND. Keep filters unchanged when continuing with `cursor`. Missing/duplicate master matches produce null joined fields without dropping products or multiplying pages. Original BIGINT and DECIMAL columns serialize as strings, datetime columns as ISO 8601, and SQL nulls remain null. `GET /api/admin/erp/products` returns the same fields and supports the same filters, with administrator authentication.
