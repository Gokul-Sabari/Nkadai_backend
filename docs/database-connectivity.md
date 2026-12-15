# Overall database connectivity

All existing dbo.tbl_* tables are retained. All added tables use tbl_ec_ names. Solid lines below are foreign-key relationships between new tables; dotted lines are logical links to existing ERP tables. Dotted legacy cardinalities describe the intended business relationship, not new database constraints. Schema: [schema.prisma](../prisma/schema.prisma). Details: [database design](database-design.md).

## 1. Storefronts, domains, WhatsApp customers and sessions

```mermaid
erDiagram
    tbl_ec_storefronts ||--o{ tbl_ec_storefront_domains : domains
    tbl_ec_storefronts ||--o{ tbl_ec_storefront_customers : memberships
    tbl_ec_customers ||--o{ tbl_ec_storefront_customers : joins
    tbl_ec_storefront_customers ||--o{ tbl_ec_customer_sessions : sessions
    tbl_ec_storefronts ||--o{ tbl_ec_whatsapp_otp_challenges : issues
    tbl_ec_customers ||--o| tbl_ec_customer_legacy_user_links : optionally_links
    tbl_Users ||..o| tbl_ec_customer_legacy_user_links : UserId
```

A customer phone identity may belong to several shops. Every session is store-specific. OTP challenges exist before a customer registers and are scoped by storefront, phone and purpose. tbl_Users association is optional; its existing passwords are never used for WhatsApp login.

## 2. Existing products, brands/groups, combos and taste

```mermaid
erDiagram
    tbl_Brand_Master |o..o{ tbl_Product_Master : Brand
    tbl_Product_Group |o..o{ tbl_Product_Master : Product_Group
    tbl_Product_Master ||..o| tbl_ec_product_profiles : Product_Id
    tbl_Brand_Master ||..o{ tbl_ec_storefront_brands : Brand_Id
    tbl_Product_Group ||..o{ tbl_ec_storefront_product_groups : Pro_Group_Id
    tbl_ec_storefronts ||--o{ tbl_ec_storefront_brands : selects
    tbl_ec_storefronts ||--o{ tbl_ec_storefront_product_groups : selects
    tbl_ec_storefronts ||--o{ tbl_ec_storefront_products : publishes
    tbl_ec_product_profiles ||--o{ tbl_ec_storefront_products : listed
    tbl_ec_storefronts ||--o{ tbl_ec_combos : offers
    tbl_ec_combos ||--|{ tbl_ec_combo_items : contains
    tbl_ec_storefront_products ||--o{ tbl_ec_combo_items : component
    tbl_ec_product_profiles ||--o{ tbl_ec_product_flavours : scores
    tbl_ec_flavours ||--o{ tbl_ec_product_flavours : describes
```

Brand/group selectors support catalogue synchronization. Explicit store-product rows determine publication and pricing. One combo contains at least two distinct products and is priced/displayed as one item. Combo minimum count is a publication/checkout rule, not a cross-row SQL constraint.

## 3. Orders using REQUIRED existing WhatsApp sales records

```mermaid
erDiagram
    tbl_ec_storefronts ||--o{ tbl_ec_orders : owns
    tbl_ec_storefront_customers ||--o{ tbl_ec_orders : places
    tbl_ec_orders ||--o{ tbl_ec_order_items : contains
    tbl_ec_storefront_products |o--o{ tbl_ec_order_items : individual_purchase
    tbl_ec_combos |o--o{ tbl_ec_order_items : combo_purchase
    tbl_ec_order_items ||--o{ tbl_ec_order_item_components : purchased_snapshots
    tbl_ec_storefront_products ||--o{ tbl_ec_order_item_components : component_product
    tbl_ec_orders ||--o| tbl_ec_order_erp_links : header_mapping
    tbl_ec_order_erp_links ||--o{ tbl_ec_order_erp_line_links : stock_mappings
    tbl_ec_order_items ||--o{ tbl_ec_order_erp_line_links : traces_purchase
    tbl_ec_order_item_components |o--o{ tbl_ec_order_erp_line_links : combo_component
    tbl_Sales_Whats_up_Order_Gen_Info ||..o| tbl_ec_order_erp_links : Pre_Ord_Id
    tbl_Sales_Whats_up_Order_Gen_Info ||..o{ tbl_Sales_Whats_up_Order_Stock_Info : Pre_Ord_Id
    tbl_Sales_Whats_up_Order_Stock_Info ||..o| tbl_ec_order_erp_line_links : Pre_Ord_Id_and_S_No
    tbl_Product_Master ||..o{ tbl_Sales_Whats_up_Order_Stock_Info : Item_Id
    tbl_Sales_Whats_up_Order_Gen_Info ||..o{ tbl_Sales_Whats_up_Expence_Info : optional_expenses
    tbl_ERP_Expence_Master ||..o{ tbl_Sales_Whats_up_Expence_Info : Expense_Id
```

Every accepted/placed ecommerce order MUST have a header in tbl_Sales_Whats_up_Order_Gen_Info and its product/component rows in tbl_Sales_Whats_up_Order_Stock_Info. Only a local draft may have no ERP link; the diagram shows the schema's draft-capable optional link. Checkout must atomically enforce one linked header and complete line mappings before successful placement. The ec order records add website-specific ownership, state, presentation and reviews; billing header/stock fields remain authoritative in the existing tables.

OrderItem chooses exactly one of productId or comboId. A single-product line maps directly to stock. A combo line snapshots its constituent products, then maps each component to stock rows. Component quantities multiply the purchased combo quantity. Link keys include store/order/component identity to prevent cross-store links. Stock row identity is logical (Pre_Ord_Id,S_No); validate uniqueness because the existing stock table has no declared unique index.

Expenses are OPTIONAL. If no actual charge/discount applies, do not write any tbl_Sales_Whats_up_Expence_Info row. Reuse tbl_ERP_Expence_Master only for existing applicable expense definitions; there is no new expense master table.

### Example: three Snack Boxes

| Website / ecommerce | Existing WhatsApp sales |
| --- | --- |
| One tbl_ec_orders row | One header with allocated Pre_Ord_Id |
| One combo order item, quantity=3, unitPrice=299 | Header total 897 before any applicable tax/expense adjustments |
| Popcorn component: 2 packs per box | Stock Bill_Qty=6, Item_Id=actual popcorn Product_Id |
| Caramel component: 1 pack per box | Stock Bill_Qty=3, Item_Id=actual caramel Product_Id |
| One header link + separate component line links | Pre_Ord_Id joins header; S_No resolves each stock row |

Amounts are allocated across component stock rows using an agreed billing/rounding policy; do not charge combo price plus full component retail prices. Unit conversion and tax/expense treatment must follow ERP rules. The Pre_Ord_Id allocator and Custome_Id customer/ledger mapping still need confirmation. Do not use MAX(id)+1 or assume tbl_Users.UserId is Custome_Id.

## 4. Reviews, preferences and customer-created fusions

```mermaid
erDiagram
    tbl_ec_order_items ||--o| tbl_ec_reviews : rated
    tbl_ec_storefront_customers ||--o{ tbl_ec_fusions : saves
    tbl_ec_storefronts ||--o{ tbl_ec_fusions : scopes
    tbl_ec_fusions ||--o{ tbl_ec_fusion_items : recipe
    tbl_ec_storefront_products ||--o{ tbl_ec_fusion_items : ingredient
```

Customer preferences are calculated from reviews of completed purchases in that storefront, with an ERP header/stock mapping. Combo reviews count once using the purchased component snapshots. A combo is a merchant-defined sale bundle; a fusion is a customer-defined gram recipe. No separate cached preference table is required.

## Implementation state

Prisma schema, additive SQL migration, reference seed, catalogue reads and review/fusion calculations reflect this design. No migration or seed was executed against the live database. Existing ERP tables were queried for metadata only. WhatsApp delivery/session handlers, checkout/order export, ERP number allocation, payments and financial reconciliation remain to be implemented before live customer sales.
