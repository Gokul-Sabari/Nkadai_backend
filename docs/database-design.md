# Ecommerce extension design for the existing SMT database

Current implementation update: see [backend v2 documentation](scalable-backend.md) for the added APIs, four new tables, seed workflow and durable order submission. This document retains the original table/calculation design; earlier statements about unimplemented administration or checkout requests are superseded by that guide.


## Existing tables remain unchanged

Read-only SQL Server metadata inspection confirmed:

| Existing table | Join column | Type | Key metadata |
| --- | --- | --- | --- |
| dbo.tbl_Product_Master | Product_Id | BIGINT, required | No declared primary key |
| dbo.tbl_Users | UserId | BIGINT, required | No declared primary key |
| dbo.tbl_Brand_Master | Brand_Id | INT, required | No declared primary key |
| dbo.tbl_Product_Group | Pro_Group_Id | INT, nullable | No declared primary key |

Product master Brand and Product_Group are nullable INT values. These masters have no declared primary keys; uniqueness of their logical IDs has not been verified. They are deliberately excluded from the managed Prisma schema. Adding a Prisma @id would incorrectly imply uniqueness. Creating foreign keys to them requires unique constraints/indexes, which would change the existing tables and is outside the requested scope. New tables therefore use typed logical ID links and read-only joins. No legacy passwords are selected or reused.

All Prisma-managed tables use the tbl_ec_ prefix. The initial migration creates only these tables and their constraints. No migration or seed has been applied to the live database. Do not use prisma db push or prisma migrate dev against this shared database: unmodeled ERP tables must never be treated as removable drift. Have a DBA review and apply the additive migration, or use migrate deploy only after reviewing existing migration history and confirming the new tbl_ec_ tables do not already exist. This is not a baseline or a redesign of the ERP schema. Keep future migrations limited to changes in tbl_ec_ tables.

## Table design

| Prisma model / SQL table | Purpose |
| --- | --- |
| Storefront / tbl_ec_storefronts | A shop identity independent of its domain; stable slug, display name and enabled flag. |
| StorefrontDomain / tbl_ec_storefront_domains | Globally unique normalized hostname -> storefront; domain verification, activation and primary-domain flag. Multiple domains can point to the same store. |
| StorefrontBrand / tbl_ec_storefront_brands | Many-to-many logical selector joining existing Brand_Id. |
| StorefrontProductGroup / tbl_ec_storefront_product_groups | Many-to-many logical selector joining existing Pro_Group_Id. |
| Product / tbl_ec_product_profiles | One extension per existing Product_Id (BIGINT); ecommerce display name/slug, taste, strength, kcal per 100g. Does not replace product master. |
| StorefrontProduct / tbl_ec_storefront_products | Explicit store catalogue membership, publication, store slug, display order and optional price override. A product can be listed in several stores. |
| User / tbl_ec_customers | WhatsApp customer identity; unique normalized E.164 phone, optional name, verification timestamp and enabled flag. Not an ERP staff login. |
| CustomerLegacyUserLink / tbl_ec_customer_legacy_user_links | Optional one-to-one logical association to existing UserId (BIGINT). No legacy account creation or changes. |
| StorefrontCustomer / tbl_ec_storefront_customers | Customer membership and active status per store; one phone identity may shop at multiple stores. |
| WhatsappOtpChallenge / tbl_ec_whatsapp_otp_challenges | Store, phone, purpose, keyed digest, key version, expiry, attempt counters, consumed/invalidated timestamps and WhatsApp delivery tracking. |
| CustomerSession / tbl_ec_customer_sessions | Unique hashed opaque token, customer/store membership, absolute/idle expiries, last activity, revocation and device metadata. |
| Flavour / tbl_ec_flavours | Extensible flavour dictionary. |
| ProductFlavour / tbl_ec_product_flavours | Named flavour scores per profile; composite key. |
| Order / tbl_ec_orders | Store/customer membership, order state, currency and timestamp. |
| OrderItem / tbl_ec_order_items | Same-store listing, quantity, immutable product name/unit-price snapshots. |
| Review / tbl_ec_reviews | One 1-5-star review per purchased item. |
| Fusion / tbl_ec_fusions | Saved recipe belonging to a store/customer membership. |
| FusionItem / tbl_ec_fusion_items | Same-store listing, grams, base flag; at most one base enforced by a filtered index. |
| Combo / tbl_ec_combos | One storefront catalogue item with its own name, image, description, price, currency and publication flag. |
| ComboItem / tbl_ec_combo_items | Distinct component products, positive unit quantities and edible grams per unit, all belonging to the combo's storefront. |
| OrderItemComponent / tbl_ec_order_item_components | Immutable component quantities, names, grams and taste/flavour snapshots for one purchased combo unit. |
| OrderErpLink / tbl_ec_order_erp_links | One-to-one ecommerce order -> existing WhatsApp sales header Pre_Ord_Id (BIGINT); required by the placement workflow. |
| OrderErpLineLink / tbl_ec_order_erp_line_links | Exact ecommerce order item/component -> existing WhatsApp stock row via its header Pre_Ord_Id and S_No; store/order/component membership enforced by new-table composite foreign keys. |

All new-table relationships use NoAction for SQL Server referential actions. IDs use NVARCHAR(100), foreign keys match, and index lengths fit SQL Server limits. ERP product/user IDs use BIGINT (serialize as decimal strings in JSON), brand/group selectors use INT. Prices use DECIMAL(18,2). CHECK constraints restrict scores, stars, quantities, prices, OTP attempts and session lifetimes. Domain activation requires verification. Exactly one primary domain at most is enforced with a filtered unique index; the application must require one when publishing a store.

```mermaid
erDiagram
  Storefront ||--o{ StorefrontDomain : routes
  Storefront ||--o{ StorefrontBrand : selects
  Storefront ||--o{ StorefrontProductGroup : selects
  Storefront ||--o{ StorefrontProduct : publishes
  Product ||--o{ StorefrontProduct : listed
  User ||--o| CustomerLegacyUserLink : links
  User ||--o{ StorefrontCustomer : joins
  Storefront ||--o{ StorefrontCustomer : serves
  StorefrontCustomer ||--o{ CustomerSession : authenticates
  Storefront ||--o{ WhatsappOtpChallenge : challenges
  StorefrontCustomer ||--o{ Order : places
  Storefront ||--o{ Combo : offers
  Combo ||--|{ ComboItem : contains
  StorefrontProduct ||--o{ ComboItem : component
  Combo ||--o{ OrderItem : purchased_as
  Order ||--o{ OrderItem : contains
  OrderItem ||--o{ OrderItemComponent : snapshots
  StorefrontProduct ||--o{ OrderItemComponent : fulfills
  StorefrontProduct |o--o{ OrderItem : single_product_purchase
  OrderItem ||--o| Review : receives
  StorefrontCustomer ||--o{ Fusion : saves
  Fusion ||--|{ FusionItem : contains
  StorefrontProduct ||--o{ FusionItem : mixes
  Product ||--o{ ProductFlavour : has
  Flavour ||--o{ ProductFlavour : describes
```

## Brands, product groups and separate domains

Example: store snacks has brand 10 and groups 20/21, and runs at snacks.example.com. Later a new storefront for brand 10 can run at brand.example.com. Assign that brand selector and its published catalogue to the new storefront; no master records or historical orders need to move. A hostname can route to only one storefront. To change the domain of an existing store, add/verify its new domain and choose it as primary; orders and sessions retain their storefront identity.

Selectors are used for onboarding/synchronization. The intended rule is an OR across configured brand and group selectors. Selector changes do not automatically change publication. A synchronization service must resolve legacy products, reject missing/duplicate logical IDs, and update explicit StorefrontProduct rows. This service is not implemented here. Deactivating/removing a listing should unpublish it, preserving order references. No configured selectors means an explicitly curated catalogue, not all ERP products. Inventory, tax and base rates remain authoritative in ERP; ecommerce priceOverride is an intentional per-store override. Product profiles are created only after manually curated taste/calorie data is available; do not invent taste scores for existing inventory.

The existing /api/products endpoint requires storefrontId and performs a parameterized join to product master. It excludes absent/duplicate master IDs and master rows that are not active. It returns ecommerce IDs and original master metadata. Consumers must distinguish these IDs. ERP edits do not update ecommerce display names automatically. Checkout must revalidate ERP availability/rates; checkout, payment, tax totals, delivery addresses and inventory reservation are not implemented in this taste API.

Read-only joins for future admin/catalogue operations (parameterize filters in code):

```sql
SELECT ep.id, pm.Product_Id, pm.Product_Code, pm.Product_Name,
       pm.Product_Rate, pm.Brand, bm.Brand_Name,
       pm.Product_Group, pg.Pro_Group
FROM dbo.tbl_ec_product_profiles ep
JOIN dbo.tbl_Product_Master pm ON pm.Product_Id = ep.legacyProductId
LEFT JOIN dbo.tbl_Brand_Master bm ON bm.Brand_Id = pm.Brand
LEFT JOIN dbo.tbl_Product_Group pg ON pg.Pro_Group_Id = pm.Product_Group;

SELECT c.id, c.phoneE164, u.UserId, u.Name, u.Company_Id, u.BranchId
FROM dbo.tbl_ec_customers c
JOIN dbo.tbl_ec_customer_legacy_user_links l ON l.userId = c.id
JOIN dbo.tbl_Users u ON u.UserId = l.legacyUserId;
```

Existing duplicate logical IDs can multiply joins. Validate uniqueness during onboarding and fail on ambiguity; no index or constraint is added to the masters. Optional user linking is an audited administrative action after identity checks; the provided ERP user schema has no reliable phone field, so automatic phone-based linking is not possible.

## Mandatory existing WhatsApp sales tables

The existing sales header and stock rows are authoritative billing records. tbl_ec_orders and tbl_ec_order_items are ecommerce extensions: they add storefront ownership, customer membership, lifecycle state, purchased combo presentation and review linkage. They are not a replacement sales ledger. OrderErpLink connects these two layers.

| Existing table | Usage | Confirmed metadata |
| --- | --- | --- |
| dbo.tbl_Sales_Whats_up_Order_Gen_Info | REQUIRED header for each placed ecommerce order | Pre_Ord_Id is nullable BIGINT with a unique index; Auto_Id is BIGINT IDENTITY. |
| dbo.tbl_Sales_Whats_up_Order_Stock_Info | REQUIRED product/component billing rows for each placed ecommerce order | Pre_Ord_Id BIGINT, S_No INT, Item_Id BIGINT, Unit_Id NVARCHAR(50), Bill_Qty/Rate/Amount DECIMAL(18,2); no declared unique index found. |
| dbo.tbl_Sales_Whats_up_Expence_Info | OPTIONAL; only actual applicable charges or discounts | Id BIGINT IDENTITY, Pre_Ord_Id BIGINT, Sno/Expense_Id INT, debit/credit values DECIMAL(18,2). |
| dbo.tbl_ERP_Expence_Master | OPTIONAL existing expense dictionary | Id BIGINT, Expence_Name NVARCHAR(150), GST/CGST/SGST/IGST percentages INT. |

No new expense master or duplicated expense detail table is added. Expense_Id logically joins tbl_ERP_Expence_Master.Id; the detail key is INT while the master ID is BIGINT, so validate range when exporting. COOLIE EXPENSES or Cash Discount @ 1% are used only if the order's business rules require them. Do not insert a blank ID=0 expense or apply a 1% discount automatically. When no expenses apply, there are zero expense rows. Existing master records are never modified by this design.

### Key mappings and source of truth

| Ecommerce field | Existing sales field |
| --- | --- |
| OrderErpLink.legacyPreOrderId | Header Pre_Ord_Id; same value in stock/expense detail. |
| OrderErpLineLink.legacySNo | Stock S_No within the linked Pre_Ord_Id. |
| Product.legacyProductId | Stock Item_Id -> tbl_Product_Master.Product_Id. |
| Verified purchaser name/mobile | Header Customer_Name / Ord_Mobile_No. |
| Checkout shipping/delivery snapshots | Header Shipp_Address / Deliv_Address. |
| Header order date and creation | Ord_Date / Created_on. |
| Final reconciled invoice total | Header Total_Invoice_value. |
| Product or combo-component billed quantity | Stock Bill_Qty. |
| Explicit ERP unit mapping | Stock Unit_Id; do not assume an INT UOM_Id can be copied without conversion. |
| Allocated component selling rate and amount | Stock Rate / Amount. |

Custome_Id is INT and its referenced customer/ledger master has not been identified. It must NOT be populated with tbl_ec_customers.id or tbl_Users.UserId. Use a validated ERP customer/ledger association, or the ERP-approved null/customer-creation workflow. Broker and transporter IDs are also separate business identities. tbl_Users remains an optional ERP/staff association, not automatically the sales customer. Only necessary optional header values should be provided after their meaning is confirmed.

Pre_Ord_Id is not an identity column. Use the existing ERP allocation procedure or a reviewed concurrency-safe allocator; never SELECT MAX(Pre_Ord_Id)+1. Auto_Id is generated by SQL Server and is not interchangeable with Pre_Ord_Id. Stock S_No has no uniqueness guarantee, so verify that each linked (Pre_Ord_Id,S_No) resolves to exactly one stock row. The new link table prevents duplicate S_No mappings within an ecommerce order; it cannot prevent unrelated legacy writers from creating ambiguous stock rows. Legacy masters/sales tables remain outside Prisma Migrate and use explicit parameterized SQL or approved existing ERP procedures.

### Order placement and combo export contract

1. Validate authenticated customer/store, published catalogue, legacy IDs and unit conversions; capture display/price/component/taste snapshots. A pending local draft may exist without an ERP link. Every accepted/placed order must have exactly one ERP header link and complete stock mappings.
2. In one SQL Server transaction, allocate Pre_Ord_Id safely, create the ERP header, create stock rows, add applicable expenses only, persist ecommerce order items/component snapshots and their links, and set the ecommerce order to its placed state. This database is shared, so use a single connection/transaction or an approved stored procedure spanning these writes. A failure rolls back all writes; do not announce success before commit. If the ERP is later externalized, use a durable outbox and an explicit pending-export state instead.
3. A single product purchase exports its true ERP product as a stock row; the line link points to its OrderItem with componentId=null. A combo exports each actual product component and links each stock row to its OrderItemComponent. Do not fabricate a combo Product_Id. Preserve separate S_No rows for distinct ecommerce purchase lines, even if they share the same product; avoid merging away their provenance. A transaction must verify that combo lines use components and individual lines do not.
4. Buying three Snack Boxes containing two popcorn packs and one caramel pack creates one ecommerce combo line (quantity=3), two purchased component snapshots (per-combo counts=2 and 1), and ERP stock rows with Bill_Qty=6 and 3 after unit conversion. Every linked stock Item_Id must match its product profile's legacyProductId. Stock row counts can expand further if ERP unit handling requires splitting; each S_No is explicitly mapped.
5. Allocate the combo selling amount across component stock rows using an agreed ERP/tax policy. Do not bill full retail component prices in addition to the combo price. Use DECIMAL arithmetic, a defined rounding/remainder allocation, and reconcile line totals, taxes and any expense/discount rows to Total_Invoice_value. Debit/credit signs and whether taxes are included in Amount are not inferred from the supplied column names; confirm the existing ERP calculation conventions first.
6. Retries must return the existing order/link rather than insert another header or re-bill stock. Use a stable checkout/order ID, row locking and the unique order/header link; concurrent duplicate attempts must roll back together. Reconcile links before retrying externally created orders.
7. Review/profile endpoints accept only completed ecommerce orders with an ERP header link and at least one line mapping. Full line completeness and order placement must be enforced by the checkout transaction. ERP header tables have no supplied completion-status column, so do not infer delivery/completion merely from header existence. Historical ERP orders need an explicit ownership/store mapping before their reviews can be attached to ecommerce customers.

The schema/link design and review eligibility checks are implemented. Checkout writes, ERP numbering, financial reconciliation and order import are not implemented and no legacy sales rows have been written. SQL Server metadata was read only; existing table types and indexes were not changed.

Read-only order reconciliation joins:

```sql
SELECT o.id AS EcommerceOrderId, o.storefrontId, h.Pre_Ord_Id,
       h.Ord_Date, h.Total_Invoice_value
FROM dbo.tbl_ec_orders o
JOIN dbo.tbl_ec_order_erp_links e ON e.orderId=o.id AND e.storefrontId=o.storefrontId
JOIN dbo.tbl_Sales_Whats_up_Order_Gen_Info h ON h.Pre_Ord_Id=e.legacyPreOrderId;

SELECT l.orderItemId, l.componentId, s.Item_Id, s.Unit_Id,
       s.Bill_Qty, s.Rate, s.Amount
FROM dbo.tbl_ec_order_erp_line_links l
JOIN dbo.tbl_ec_order_erp_links e ON e.orderId=l.orderId AND e.storefrontId=l.storefrontId
JOIN dbo.tbl_Sales_Whats_up_Order_Stock_Info s
  ON s.Pre_Ord_Id=e.legacyPreOrderId AND s.S_No=l.legacySNo;

-- Separate optional query: joining expenses to stock directly would multiply rows.
SELECT e.orderId, x.Sno, m.Expence_Name, x.Expence_Value_DR, x.Expence_Value_CR
FROM dbo.tbl_ec_order_erp_links e
JOIN dbo.tbl_Sales_Whats_up_Expence_Info x ON x.Pre_Ord_Id=e.legacyPreOrderId
LEFT JOIN dbo.tbl_ERP_Expence_Master m ON m.Id=x.Expense_Id;
```

## Combos: multiple products displayed as one item

The fixed website selling price and immutable component billing allocations are specified in [combo pricing](combo-pricing.md). ComboItem.allocationWeight is a monetary distribution weight; OrderItemComponent.allocatedAmountPerCombo snapshots the share of the purchased combo unit price. These are internal ERP allocations, never additional customer prices.

A merchant combo has its own name, image, store slug, price and currency. It has no fabricated Product_Id in ERP. ComboItem joins two or more distinct existing ecommerce product listings, retaining their original ERP product associations. Combos are storefront-specific and can contain products from several brands/groups if those products have been explicitly listed in that store. The same ERP product can be sold separately and in multiple combos. Nested combos are intentionally not supported.

Example: Snack Box at INR 299 contains two 50g Popcorn packs and one 100g Caramel Popcorn pack. The catalogue displays one Snack Box card. Its component rows contain quantities 2 and 1, gramsPerUnit 50 and 100. One combo weighs 200g. The combo selling price is independent of the sum of individual selling prices; it is never calculated by averaging component prices. Product and combo slugs have separate namespaces; use distinct /products/:slug and /combos/:slug routes.

GET /api/combos?storefrontId=... returns published combos with at least two distinct, published components, kind:COMBO, contents, price and gram-weighted taste/nutrition. GET /api/products returns kind:PRODUCT. This is publication availability only; ERP stock/active-state revalidation, admin create/update/publication APIs and checkout are not implemented for combos yet. Publication services must require at least two distinct components, positive counts/grams, an active store and valid active/unique ERP masters. Do not advertise a combo as in stock based only on its publication flag.

An OrderItem references exactly one of productId or comboId; SQL enforces this exclusive choice. productName snapshots the purchased display name (the combo name for a bundle), quantity is the number of combo units, and unitPrice is the price of one combo. For a combo line, checkout must atomically copy each component into OrderItemComponent, including product name, units per ONE combo, grams per unit, and validated ProductProfile JSON. Validate component count and store membership in that transaction. These rows are purchase snapshots, not live references to the editable combo composition. SQL validates that snapshot JSON is syntactically valid; the application validates its shape and score ranges.

For an order quantity of 3 Snack Boxes, fulfillment consumes 6 Popcorn packs and 3 Caramel packs. Stock must be reserved/decremented atomically for the underlying ERP components, not for a fictitious combo stock record. Available combo units are bounded by min(floor(available component units / units per combo)), with unit conversion and concurrent purchases handled by the inventory service. If one component is unavailable, the combo is unavailable. Tax allocation, partial returns and price allocation among components require checkout/refund policy; those services are outside this change.

A combo is a predefined bundle sold by the merchant; a fusion is a customer-created gram recipe. A whole-combo review contributes once to the customer profile using the purchased component snapshot weighted by quantity * gramsPerUnit. It does not give each component the full review stars independently. This is an explicit preference-model assumption, since rating a bundle does not identify which individual component was liked. Component-specific ratings could be added separately later. Individual-product reviews retain the existing calculation based on the current product profile.

For the example, total edible mass=2*50+1*100=200g. With 380 and 450 kcal per 100g, total calories=830 and caloriesPer100g=415. Editing the current combo later does not change the purchased combo's review profile. Editing a combo price does not change a saved order's unitPrice. Existing purchases retain their store and component links; unpublish instead of deleting referenced records.

## WhatsApp OTP and sessions: original design contract

Runtime OTP, bearer sessions and logout are now implemented; see [the current account portal contract](account-portal.md). The cookie-based flow below is the original proposed design, not the deployed API contract. The current backend uses explicit bearer credentials and a configurable HTTPS delivery adapter. Remaining deployment and integration work is described in that guide.

Original proposed flow:

1. Resolve a verified, active hostname to storefrontId using a trusted host/proxy configuration. Do not trust a client-provided storefront ID as an authorization boundary.
2. Normalize the phone to E.164. Apply per-phone, per-IP and per-store send/verify limits, resend cooldown and abuse controls. Rate-limit state needs an atomic shared service such as Redis, or additional dedicated database counters. Challenge history alone is not an atomic distributed rate limiter.
3. Generate a cryptographically random short-lived OTP (suggested lifetime 5 minutes). Store HMAC-SHA256 over challenge ID, store, phone, purpose and OTP using a versioned secret outside the DB; a plain SHA digest of a six-digit code is insufficient. Never store/log the OTP. Send via the chosen WhatsApp provider's authentication template. Record sentAt, providerMessageId and deliveryStatus; never log in after a failed send. No provider has been configured or contacted.
4. Verify in a transaction with locking/conditional updates: correct store/phone/purpose, unexpired, sent, not consumed/invalidated, attempts below max. Atomically increment attempts and consume once. Concurrent requests must not reuse a successful OTP. Resends invalidate older challenges for the same store/phone/purpose. On success, create/find the customer, set verifiedAt, create/reactivate permitted store membership, and issue a session in the same transaction. A blocked customer/member cannot be reactivated merely by OTP.
5. Generate a high-entropy opaque session token (at least 32 random bytes). Store only SHA-256 tokenHash; return the raw token in a Secure, HttpOnly, SameSite=Lax host-only cookie. Rotate on successful login and security-sensitive changes. Enforce both absolute and idle expiry, active store/customer/membership, and revokedAt on every authenticated request. Suggested expiry policy: 30-day absolute and 7-day idle, configurable by application policy. Throttle lastSeenAt writes. Logout revokes the row and clears the cookie. Never log tokens.
6. Use CSRF protection and origin checks on cookie-authenticated writes. Protect OTP/session responses against account enumeration and brute force. Separate domains use separate cookies and per-store sessions; sharing a global phone identity is not cross-domain single sign-on. Cross-domain SSO would require a dedicated exchange flow, not a shared cookie.
7. Schedule cleanup for expired challenges and old revoked sessions; retain minimal delivery/device metadata under a defined retention policy. WhatsApp provider credentials, OTP HMAC secrets, and API tokens belong in secret storage, never in these tables or committed files.

Tenant isolation is enforced structurally for memberships, orders, order items, fusions, fusion items and sessions through composite foreign keys. Runtime authentication and ownership checks now enforce bearer sessions on private endpoints. Compatibility endpoints still accept explicit userId/storefrontId values, but reject any mismatch with the session. The /me endpoints derive scope entirely from the session. Live provider delivery requires the gateway adapter described in account-portal.md.

## Taste calculation decisions retained

Dimensions: sweet, hot, salt, umami (the document says five tastes but lists four). Strength is continuous 0-10; mild=3.3, balanced=6.6, strong=9.9 are reference points.

Customer score = sum(product score * stars) / total stars from reviewed COMPLETED purchases within that storefront. Quantity does not multiply review influence. Unrated purchases are excluded; no reviews returns profile:null. Named flavours use the same denominator, with absent flavours contributing zero. No cached average is stored. Current catalogue taste values are used; versioned snapshots are needed if past scores must be immutable.

Fusion score = sum(product score * grams) / total grams. Calories per 100g use normalized gram weights. Serving calories = sum(kcal per 100g * grams / 100). Preview returns differences from the store customer's preference. The API requires one base and at least one extra; the database enforces at most one base. No automatic optimization or 50%-base-calorie constraint is imposed because the source example conflicts with that rule.

Corrected source example: Ragi sweet=2, caramel hot=0. With stars 5,5,2,3: sweet=43/15, hot=41/15, salt=42/15, umami=66/15. Using strengths 6.6,3.3,9.9,6.6 gives preference strength=5.94. The 50g popcorn + 20g caramel + 10g cheese fusion gives sweet=3, hot=2.25, salt=2.75, umami=5.75, strength=6.1875, 410 kcal/100g and 328 kcal for 80g. These are test examples only, not seeded into the ERP database.

Reference: [Prisma existing-database introspection](https://www.prisma.io/docs/cli/v7/db/pull). Only schema metadata was queried from the live server; its self-signed certificate was trusted for that one encrypted metadata read. The application's TLS settings were left unchanged, so connecting still requires a trusted server certificate or an explicitly configured trust decision.
