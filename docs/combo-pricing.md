# One website price per combo

The combo is sold as ONE catalogue item at ONE fixed website price. Individual product prices are not added to the combo selling price. The same products can still be sold individually at their own prices.

| Table / field | Responsibility |
| --- | --- |
| tbl_ec_combos.price | Authoritative website price for ONE whole combo; DECIMAL(18,2). |
| tbl_ec_combos.currency | Currency of the combo price. |
| tbl_ec_combo_items.quantity | Product packs/units inside ONE combo. |
| tbl_ec_combo_items.allocationWeight | Positive DECIMAL(18,6) relative share for the complete component line in one combo. This is not a selling price. Default 1 gives equal shares to each distinct product line. |
| tbl_ec_order_items.quantity | Number of complete combos purchased. |
| tbl_ec_order_items.unitPrice | Immutable price charged for ONE combo at purchase. |
| tbl_ec_order_item_components.quantity | Purchased component packs/units per ONE combo. |
| tbl_ec_order_item_components.allocatedAmountPerCombo | Immutable allocated share of ONE purchased combo price; DECIMAL(18,2), for ERP/refund accounting. |
| Existing stock Rate / Amount | Allocated billing values for actual component units, never additional customer charges. |

## Example

Website card: Snack Box, price INR 299.00, contents: 2 Popcorn packs + 1 Caramel pack.

For component-line weights 200 and 100:

| Component | Units per combo | Allocation per combo | Units for 3 combos | ERP allocated amount for 3 combos |
| --- | ---: | ---: | ---: | ---: |
| Popcorn | 2 | 199.33 | 6 | 597.99 |
| Caramel | 1 | 99.67 | 3 | 299.01 |
| Total | 3 packs | 299.00 | 9 packs | 897.00 |

The customer sees ONE order line: Snack Box x 3, unit price 299.00, merchandise total 897.00. The customer does not pay the combo price plus the component allocations. Separate taxes, delivery, coupons or other adjustments require an agreed checkout/ERP policy and are not inferred by this design.

## Checkout invariants

- Read the current published combo price server-side; never trust a submitted browser price.
- If a per-combo markdown applies, determine the actual charged unit price before allocating it. Snapshot that value in OrderItem.unitPrice.
- Component allocations MUST sum exactly to parent unitPrice for ONE combo.
- Component allocations multiplied by order quantity MUST sum exactly to the combo merchandise line amount.
- Snapshot price, component contents and allocations in the same placement transaction. Later catalogue edits do not rewrite purchased allocations.
- Allocation weights represent shares of the whole component line, including its units, not per-pack weights. They are monetary allocation policy and are independent of nutrition gram weights.
- Weights may be explicitly curated or computed from validated reference retail price times units per combo. Equal weights are the default policy; do not silently claim they came from ERP retail prices.
- A zero-price combo is permitted and allocates zero to all components.

SQL CHECK constraints enforce positive allocation weights and nonnegative allocations. The cross-row sums must be validated by the checkout transaction. Checkout/export handlers are still pending; adding columns alone does not enforce the sum.

## Exact arithmetic and ERP rounding

src/combo-pricing.ts provides allocateComboPrice: decimal-string inputs, integer minor-unit arithmetic, and deterministic largest-remainder allocation. It never uses binary floating-point currency arithmetic. Snapshot its allocations in tbl_ec_order_item_components before billing export. Order quantity scales the saved per-combo amounts, avoiding a different allocation every time quantity changes.

The existing ERP Rate is DECIMAL(18,2). Some component allocations cannot divide evenly by billed units. In the example, 597.99 / 6 = 99.665. If ERP requires Amount = Bill_Qty * Rate, split that component into stock rows: 3 units at 99.66 and 3 at 99.67. The existing tbl_ec_order_erp_line_links design permits multiple ERP rows per purchased component. Use the ERP-approved rounding/tax policy and verify the total; do not silently round all 6 units up and overcharge.

The existing sales header remains the invoice record, stock rows remain actual product billing/fulfillment records, and expenses remain optional. No legacy table changes, new legacy products, or live sales writes are required by this schema update.

```mermaid
erDiagram
    tbl_ec_combos ||--|{ tbl_ec_combo_items : has_components
    tbl_ec_combos ||--o{ tbl_ec_order_items : purchased_at_one_price
    tbl_ec_order_items ||--o{ tbl_ec_order_item_components : snapshots_price_shares
    tbl_ec_order_item_components ||--o{ tbl_ec_order_erp_line_links : allocates_to_stock
    tbl_ec_storefront_products ||--o{ tbl_ec_combo_items : existing_product
```
