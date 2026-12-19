# Delivery purchases and reviews

Send the OTP login bearer token in `Authorization: Bearer <token>`.
No storefront ID, retailer ID, customer ID or phone parameter is required.
Ownership uses the signed-in customer's verified phone matched against
`tbl_Retailers_Master.Whatsapp`, including every retailer with the same number.
Full international numbers allow a leading `+` or `00` and presentation punctuation.
For verified `+91` mobile numbers, matching also accepts the retailer's 10-digit
Indian mobile number or its `0`-prefixed form. This national-number comparison is
limited to Indian mobiles; foreign numbers are compared in full.

`GET /api/me/deliveries?limit=20` returns delivery headers from
`tbl_Sales_Delivery_Gen_Info` with nested `items` from
`tbl_Sales_Delivery_Stock_Info`, joined on `Delivery_Order_Id = Do_Id`.
Each stock item includes `id` (string `DO_St_Id`), `productId` (string `Item_Id`)
and the signed-in customer's `review`, or null. Header and stock fields retain
their ERP column names. Follow `nextCursor` or `nextPage` for subsequent pages.
Each stock item also includes `canReview` and `reviewEligibilityReason`. Pending
delivery items have `canReview: false` and reason `PURCHASE_NOT_DELIVERED`.
`GET /api/me/deliveries/{id}` returns a single owned invoice by `Do_Id`.
An unowned invoice returns 404; no matching retailer returns an empty history.

Both list and detail endpoints include these master fields:

| Master | Delivery or stock fields |
| --- | --- |
| `tbl_Retailers_Master` | `retailerName`, `retailerCode` |
| `tbl_Branch_Master` | `branchName`, `branchCode` |
| `tbl_Voucher_Type` | `voucherTypeName` |
| `tbl_Employee_Master` | `deliveryPersonName` |
| `tbl_Status` | `deliveryStatusName`, `cancelStatusName` |
| `tbl_Product_Master` | `productName`, `productCode`, `productDescription`, `productImageName`, `productImagePath` |
| `tbl_Brand_Master` | `brandId`, `brandName` |
| `tbl_Product_Group` | `productGroupId`, `productGroupName` |
| `tbl_Pack_Master` | `packId`, `packName` |
| `tbl_POS_Brand` | `posBrandId`, `posBrandName` |
| `tbl_Godown_Master` | `godownName` |
| `tbl_UOM` | `unitName`, `actualUnitName`, `alternateActualUnitName`, `productUnitName` |

Product fields and related product IDs are current master values; invoice prices,
quantities and ERP fields retain their recorded purchase values. Historical items
remain visible when their product is now inactive. Missing or ambiguous master IDs
produce null descriptive fields without removing or duplicating purchase records.

Create or update a review with `POST` or `PUT` to
`/api/me/delivery-items/{stockId}/review`, using the stock item's `id`:

```json
{ "stars": 5, "comment": "Good product" }
```

Ratings must be integers from 1 to 5; comments are optional, up to 2,000 characters.
Product and delivery IDs come from the owned stock row. Reviews require positive
`Bill_Qty` and a unique invoice/stock ID. Eligibility is rechecked on every update
inside the write transaction. Duplicate submissions update the customer's existing
review for that stock item. Multiple retailer IDs sharing the verified number are eligible.

The current database's `tbl_Status` labels confirm `7 = Delivered`,
`3 = Completed`, `4 = Canceled`, and `6 = Return`. Configure
`REVIEW_DELIVERY_STATUS=7` and `REVIEW_ACTIVE_CANCEL_STATUS=3` to require
delivered, completed invoices. Without both values, review writes return 503.
Unowned or missing purchases return 404. Owned but ineligible items return 409,
with code `PURCHASE_NOT_DELIVERED`, `PURCHASE_NOT_COMPLETED` or `PURCHASE_ITEM_INVALID`.
The review API rechecks eligibility before every write, even if `canReview` was
true when the delivery list was loaded.

Reviews live in the additive `tbl_ec_delivery_reviews` table. ERP tables remain
unchanged. These reviews are returned with delivery items; the existing ecommerce
order-item review and taste-profile calculation APIs retain their own review history.
