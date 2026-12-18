// Shared by routes and Swagger so every documented resource has a real handler.
export const addressFields = 'id name firstName lastName company address1 address2 city province provinceCode zip country countryCodeV2 phone';
export const productFields = `id legacyResourceId title handle descriptionHtml vendor productType status tags createdAt updatedAt
  onlineStoreUrl totalInventory options { id name values } featuredMedia { id mediaContentType alt preview { image { url altText width height } } }
  priceRangeV2 { minVariantPrice { amount currencyCode } maxVariantPrice { amount currencyCode } }
  seo { title description }`;
export const variantFields = `id legacyResourceId title displayName sku barcode price compareAtPrice inventoryQuantity
  inventoryPolicy taxable selectedOptions { name value } image { url altText width height }
  inventoryItem { id tracked } product { id title handle }`;
export const customerFields = `id legacyResourceId displayName firstName lastName createdAt updatedAt tags note state
  numberOfOrders amountSpent { amount currencyCode } defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber }
  defaultAddress { ${addressFields} }`;
export const orderFields = `id legacyResourceId name createdAt updatedAt cancelledAt cancelReason currencyCode
  displayFinancialStatus displayFulfillmentStatus email phone note tags
  customer { id displayName } shippingAddress { ${addressFields} } billingAddress { ${addressFields} }
  currentTotalPriceSet { shopMoney { amount currencyCode } } currentSubtotalPriceSet { shopMoney { amount currencyCode } }
  currentTotalTaxSet { shopMoney { amount currencyCode } } currentTotalDiscountsSet { shopMoney { amount currencyCode } }
  totalShippingPriceSet { shopMoney { amount currencyCode } }`;
export const collectionFields = 'id legacyResourceId title handle descriptionHtml updatedAt sortOrder image { url altText width height } seo { title description }';
export const locationFields = 'id legacyResourceId name isActive fulfillsOnlineOrders address { address1 address2 city province provinceCode zip country countryCode phone }';
export const inventoryFields = 'id legacyResourceId sku tracked requiresShipping createdAt updatedAt unitCost { amount currencyCode } measurement { weight { value unit } }';
export const lineFields = `id name sku quantity currentQuantity variant { id } product { id }
  originalUnitPriceSet { shopMoney { amount currencyCode } } discountedTotalSet { shopMoney { amount currencyCode } }
  taxLines { title rate priceSet { shopMoney { amount currencyCode } } }`;
export const metafieldFields = 'id namespace key type value description createdAt updatedAt';

export const resources = [
  { path: 'products', root: 'products', singular: 'product', type: 'Product', fields: productFields, scope: 'read_products', search: true },
  { path: 'variants', root: 'productVariants', singular: 'productVariant', type: 'ProductVariant', fields: variantFields, scope: 'read_products', search: true },
  { path: 'collections', root: 'collections', singular: 'collection', type: 'Collection', fields: collectionFields, scope: 'read_products', search: true },
  { path: 'customers', root: 'customers', singular: 'customer', type: 'Customer', fields: customerFields, scope: 'read_customers and protected customer data approval', search: true },
  { path: 'orders', root: 'orders', singular: 'order', type: 'Order', fields: orderFields, scope: 'read_orders (read_all_orders for history beyond 60 days)', search: true },
  { path: 'locations', root: 'locations', singular: 'location', type: 'Location', fields: locationFields, scope: 'read_locations', search: false },
  { path: 'inventory-items', root: 'inventoryItems', singular: 'inventoryItem', type: 'InventoryItem', fields: inventoryFields, scope: 'read_inventory', search: true },
] as const;

export const children = [
  { parent: 'products', root: 'product', type: 'Product', path: 'variants', field: 'variants', fields: variantFields, scope: 'read_products' },
  { parent: 'products', root: 'product', type: 'Product', path: 'images', field: 'images', fields: 'id url altText width height', scope: 'read_products' },
  { parent: 'products', root: 'product', type: 'Product', path: 'media', field: 'media', fields: 'id mediaContentType alt preview { image { url altText width height } } ... on MediaImage { image { url altText width height } } ... on Video { sources { url mimeType } } ... on ExternalVideo { embedUrl host } ... on Model3d { sources { url mimeType } }', scope: 'read_products' },
  { parent: 'products', root: 'product', type: 'Product', path: 'metafields', field: 'metafields', fields: metafieldFields, scope: 'read_products' },
  { parent: 'variants', root: 'productVariant', type: 'ProductVariant', path: 'metafields', field: 'metafields', fields: metafieldFields, scope: 'read_products' },
  { parent: 'collections', root: 'collection', type: 'Collection', path: 'products', field: 'products', fields: productFields, scope: 'read_products' },
  { parent: 'collections', root: 'collection', type: 'Collection', path: 'metafields', field: 'metafields', fields: metafieldFields, scope: 'read_products' },
  { parent: 'customers', root: 'customer', type: 'Customer', path: 'addresses', field: 'addressesV2', fields: addressFields, scope: 'read_customers and protected customer data approval' },
  { parent: 'customers', root: 'customer', type: 'Customer', path: 'orders', field: 'orders', fields: orderFields, scope: 'read_customers and read_orders' },
  { parent: 'customers', root: 'customer', type: 'Customer', path: 'metafields', field: 'metafields', fields: metafieldFields, scope: 'read_customers' },
  { parent: 'orders', root: 'order', type: 'Order', path: 'line-items', field: 'lineItems', fields: lineFields, scope: 'read_orders' },
  { parent: 'orders', root: 'order', type: 'Order', path: 'metafields', field: 'metafields', fields: metafieldFields, scope: 'read_orders' },
  { parent: 'orders', root: 'order', type: 'Order', path: 'fulfillment-orders', field: 'fulfillmentOrders', fields: 'id status requestStatus createdAt updatedAt assignedLocation { name location { id } }', scope: 'read_merchant_managed_fulfillment_orders (other fulfillment types require their respective scopes)' },
  { parent: 'inventory-items', root: 'inventoryItem', type: 'InventoryItem', path: 'levels', field: 'inventoryLevels', fields: 'id location { id name } quantities(names:["available","on_hand","committed","incoming","reserved"]) { name quantity }', scope: 'read_inventory' },
] as const;

export const pageSelection = 'pageInfo { hasNextPage hasPreviousPage startCursor endCursor }';
