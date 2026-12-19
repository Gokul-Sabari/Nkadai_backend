# Nkadai account portal: implementation and ERP handover

Current implementation update: see [backend v2 documentation](scalable-backend.md) for the added APIs, four new tables, seed workflow and durable order submission. This document retains the original table/calculation design; earlier statements about unimplemented administration or checkout requests are superseded by that guide.


## What is implemented

The existing SQL Server table design, product/flavour profiles, merchant combos and saved fusions remain in place. WhatsApp login and bearer session enforcement are now implemented. This is a backend API; a customer frontend, live provider connection and ERP checkout are still required before customers can purchase through this portal.

| Customer action | API |
| --- | --- |
| Enter WhatsApp number in international format | POST /api/auth/otp/request with `{ "phone": "+919876543210" }` |
| Enter the received six-digit code | POST /api/auth/otp/verify with `requestId` and string `code` |
| Open account | GET /api/me |
| View calculated taste and flavour preference | GET /api/me/profile |
| View purchases or saved recipes | GET /api/me/orders or /api/me/creations; page and limit supported |
| List individual products / combos | GET /api/products or /api/combos with storefrontId |
| Rate a purchase | PUT /api/order-items/:id/review with stars and optional comment; storefrontId/userId query values must match the session |
| Preview / save a fusion | POST /api/fusions/preview or /api/fusions; existing body contract retained, storefrontId/userId must match the session |
| Log out | POST /api/auth/logout |

Send `Authorization: Bearer <token>` on private APIs. Keep the browser token in memory and clear it and private account state on logout. Reloading requires login again unless a separate secure frontend session layer is introduced. This API does not set cookies or implement Shopify SSO. Do not put tokens in URLs or logs. Use HTTPS and serve the frontend/API through the same verified hostname. Different domains have independent sessions.

Every private request checks the session's store, active user, active membership, revocation, absolute expiry and idle expiry. Sessions last at most 30 days, with a seven-day idle limit. Activity writes are throttled to once per minute. A new successful login revokes previous sessions for that customer/store. Public catalogue publication remains scoped by storefrontId; it conveys no private account access.

## Configure delivery and database

Deploy the reviewed additive tbl_ec_* migration using the existing documented process, then onboard the actual storefront and verified active domain in tbl_ec_storefront_domains. The request Host must match that domain. Express proxy trust is not enabled; configure a trusted reverse proxy to preserve the approved Host. Do not enable arbitrary forwarded-host/IP trust. IP rate limits behind a proxy currently apply to the proxy's address and may need deployment-specific trusted proxy configuration.

OTP digests are keyed with the configured provider token (ASKEVA_TOKEN or WHATSAPP_OTP_GATEWAY_TOKEN), so use the same token on every instance. Changing it invalidates outstanding codes. Configure WHATSAPP_OTP_GATEWAY_URL and WHATSAPP_OTP_GATEWAY_TOKEN. The gateway is an adapter you operate for the selected provider; it is not a direct Meta/Twilio integration.

The API sends an HTTPS POST with Authorization Bearer gateway-token and JSON `{ requestId, phone, code, expiresInSeconds: 300 }`. The adapter must dispatch the approved WhatsApp authentication template and return a successful HTTP status only when accepted for delivery. It must protect/redact the code and credentials. The API times out after ten seconds and does not follow redirects. Missing settings or failed delivery cannot produce a usable login challenge. No actual messages were sent during development.

Codes expire after five minutes and allow five attempts. Digests bind request, store, phone, purpose and code with HMAC-SHA256. Request limits are one per minute and five per hour for a store/phone, and twenty per hour for a store/IP. Database serializable transactions enforce these limits across workers and claim each successful code once. Concurrent SQL conflicts abort rather than bypassing limits; retry the request after a delay. Resends invalidate previous codes. Provider outages still consume the send quota. Schedule cleanup for expired challenges and revoked sessions according to your retention policy.

## Keep the ERP records authoritative

The repository's prior metadata inspection identifies these actual names:

| Existing table | Role |
| --- | --- |
| tbl_Product_Master | Individual ERP product, rate, brand, group and active state |
| tbl_Users | Separate existing ERP account; optional explicitly verified association through tbl_ec_customer_legacy_user_links |
| tbl_Sales_Whats_up_Order_Gen_Info | Initial sales header |
| tbl_Sales_Whats_up_Order_Stock_Info | Initial product/component sales lines |

The shortened names in the request must be confirmed against the deployment. No alternate sales tables are created. Existing documentation says tbl_Users has no reliable phone field, so phone login creates/finds tbl_ec_customers and does not guess an ERP user association or reuse staff passwords.

A placed order must atomically write the existing WhatsApp header and stock lines and their tbl_ec_order_erp_links/tbl_ec_order_erp_line_links. A merchant combo has one customer selling price, and expands into real Product_Id component rows. Its allocated component amounts sum to the combo selling price. Later ERP conversion into another document format must retain the initial preorder reference; it must not create a second customer purchase or lose the original review association.

Before implementing live purchase writes, confirm the order-number allocator, exact deployed table names/required columns, ledger/customer mapping, ERP unit conversion, tax inclusion and rounding, stock reservation, completion state and downstream document reference. These rules are not inferable from names and types. No live ERP writes, payment processing or deployment were performed. The current API lists orders already connected by an integration; it does not place orders or import unlinked historical ERP purchases.

## Calculation rules and corrected numbers

The supplied document lists four taste dimensions: sweet, hot, salt and umami. Named flavours remain extensible (cheesy, caramel, nutty, etc.). Strength is a separate continuous 0–10 score, with mild 3.3, balanced 6.6 and strong 9.9 as reference points.

Customer preference = sum(product score × review stars) / sum(stars). Use completed ERP-linked purchases within the storefront. Exclude unrated items; no reviews returns profile null. Editing a review replaces its contribution. Whole-combo reviews count once using gram-weighted purchased component snapshots. Named flavours and strength use the same star weighting; an absent named flavour contributes zero. This explicitly resolves the source's conflict between unweighted flavour counts and review-weighted preference.

Using the first source taste table and stars 5, 5, 2, 3:

| Dimension | Numerator / 15 | Correct score |
| --- | --- | --- |
| Sweet | (3×5 + 4×5 + 1×2 + 2×3) / 15 | 2.8667 |
| Hot | (2×5 + 0×5 + 8×2 + 5×3) / 15 | 2.7333 |
| Salt | (3×5 + 1×5 + 5×2 + 4×3) / 15 | 2.8000 |
| Umami | (7×5 + 3×5 + 5×2 + 2×3) / 15 | 4.4000 |

The source's unweighted strength example is 29.7/4 = 7.425, rather than 7.2. Its product strength assignments also conflict between tables. With the fusion-table strengths 6.6, 3.3, 9.9 and Ragi strength 6.6, the star-weighted strength is 89.1/15 = 5.94. These are illustrative inputs, not production product data.

For 50g popcorn, 20g caramel and 10g cheese, shares are 62.5%, 25%, 12.5%. Using caramel hot=0 gives:

| Result | Value |
| --- | --- |
| Sweet / hot / salt / umami | 3 / 2.25 / 2.75 / 5.75 |
| Strength | 6.1875 |
| Calories per 100g | 410 kcal |
| Calories for actual 80g portion | 328 kcal |

Fusion scores = sum(score × grams) / total grams. Serving calories = sum(kcal per 100g × grams / 100). Customer stars determine the preference target; they do not change the nutritional composition of a selected recipe. Preview returns differences from the preference. Automatic recipe adjustment and the conflicting requirement that the base supply half the calories remain unimplemented until their constraints are agreed. Existing examples use a 50g base supplying 190/328 calories, which is approximately 57.93%, not half.

Brand-specific health preferences, medical/nutrition recommendation rules, offers, wallets and Shopify cart/session handover remain future work. Current calculated profiles are storefront-specific; a storefront containing multiple brands has one combined profile, not separate brand profiles. See database-design.md and combo-pricing.md for the existing relationships and pricing allocations.
