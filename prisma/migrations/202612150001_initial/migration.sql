BEGIN TRY

BEGIN TRAN;

-- CreateSchema
IF NOT EXISTS (SELECT * FROM sys.schemas WHERE name = N'dbo') EXEC sp_executesql N'CREATE SCHEMA [dbo];';

-- CreateTable
CREATE TABLE [dbo].[ec_storefronts] (
    [id] NVARCHAR(100) NOT NULL,
    [slug] NVARCHAR(100) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [ec_storefronts_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_storefronts_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_storefronts_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_storefronts_slug_key] UNIQUE NONCLUSTERED ([slug])
);

-- CreateTable
CREATE TABLE [dbo].[ec_storefront_domains] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [hostname] VARCHAR(253) NOT NULL,
    [isPrimary] BIT NOT NULL CONSTRAINT [ec_storefront_domains_isPrimary_df] DEFAULT 0,
    [verifiedAt] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [ec_storefront_domains_isActive_df] DEFAULT 0,
    CONSTRAINT [ec_storefront_domains_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_storefront_domains_hostname_key] UNIQUE NONCLUSTERED ([hostname])
);

-- CreateTable
CREATE TABLE [dbo].[ec_storefront_brands] (
    [storefrontId] NVARCHAR(100) NOT NULL,
    [legacyBrandId] INT NOT NULL,
    CONSTRAINT [ec_storefront_brands_pkey] PRIMARY KEY CLUSTERED ([storefrontId],[legacyBrandId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_storefront_product_groups] (
    [storefrontId] NVARCHAR(100) NOT NULL,
    [legacyProductGroupId] INT NOT NULL,
    CONSTRAINT [ec_storefront_product_groups_pkey] PRIMARY KEY CLUSTERED ([storefrontId],[legacyProductGroupId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_customers] (
    [id] NVARCHAR(100) NOT NULL,
    [phoneE164] VARCHAR(16) NOT NULL,
    [name] NVARCHAR(200),
    [phoneVerifiedAt] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [ec_customers_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_customers_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ec_customers_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_customers_phoneE164_key] UNIQUE NONCLUSTERED ([phoneE164])
);

-- CreateTable
CREATE TABLE [dbo].[ec_customer_legacy_user_links] (
    [userId] NVARCHAR(100) NOT NULL,
    [legacyUserId] BIGINT NOT NULL,
    [linkedAt] DATETIME2 NOT NULL CONSTRAINT [ec_customer_legacy_user_links_linkedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_customer_legacy_user_links_pkey] PRIMARY KEY CLUSTERED ([userId]),
    CONSTRAINT [ec_customer_legacy_user_links_legacyUserId_key] UNIQUE NONCLUSTERED ([legacyUserId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_storefront_customers] (
    [storefrontId] NVARCHAR(100) NOT NULL,
    [userId] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [ec_storefront_customers_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_storefront_customers_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_storefront_customers_pkey] PRIMARY KEY CLUSTERED ([storefrontId],[userId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_whatsapp_otp_challenges] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [phoneE164] VARCHAR(16) NOT NULL,
    [purpose] VARCHAR(30) NOT NULL CONSTRAINT [ec_whatsapp_otp_challenges_purpose_df] DEFAULT 'LOGIN',
    [codeDigest] VARCHAR(64) NOT NULL,
    [digestKeyVersion] INT NOT NULL CONSTRAINT [ec_whatsapp_otp_challenges_digestKeyVersion_df] DEFAULT 1,
    [attempts] INT NOT NULL CONSTRAINT [ec_whatsapp_otp_challenges_attempts_df] DEFAULT 0,
    [maxAttempts] INT NOT NULL CONSTRAINT [ec_whatsapp_otp_challenges_maxAttempts_df] DEFAULT 5,
    [expiresAt] DATETIME2 NOT NULL,
    [consumedAt] DATETIME2,
    [invalidatedAt] DATETIME2,
    [sentAt] DATETIME2,
    [providerMessageId] NVARCHAR(200),
    [deliveryStatus] VARCHAR(30) NOT NULL CONSTRAINT [ec_whatsapp_otp_challenges_deliveryStatus_df] DEFAULT 'PENDING',
    [requestIpHash] VARCHAR(64),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_whatsapp_otp_challenges_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_whatsapp_otp_challenges_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[ec_customer_sessions] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [userId] NVARCHAR(100) NOT NULL,
    [tokenHash] VARCHAR(64) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_customer_sessions_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [lastSeenAt] DATETIME2 NOT NULL CONSTRAINT [ec_customer_sessions_lastSeenAt_df] DEFAULT CURRENT_TIMESTAMP,
    [idleExpiresAt] DATETIME2 NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [revokedAt] DATETIME2,
    [userAgent] NVARCHAR(500),
    [ipHash] VARCHAR(64),
    CONSTRAINT [ec_customer_sessions_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_customer_sessions_tokenHash_key] UNIQUE NONCLUSTERED ([tokenHash])
);

-- CreateTable
CREATE TABLE [dbo].[ec_product_profiles] (
    [id] NVARCHAR(100) NOT NULL,
    [legacyProductId] BIGINT NOT NULL,
    [slug] NVARCHAR(200) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [sweet] FLOAT(53) NOT NULL,
    [hot] FLOAT(53) NOT NULL,
    [salt] FLOAT(53) NOT NULL,
    [umami] FLOAT(53) NOT NULL,
    [strength] FLOAT(53) NOT NULL,
    [caloriesPer100g] FLOAT(53) NOT NULL,
    CONSTRAINT [ec_product_profiles_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_product_profiles_legacyProductId_key] UNIQUE NONCLUSTERED ([legacyProductId]),
    CONSTRAINT [ec_product_profiles_slug_key] UNIQUE NONCLUSTERED ([slug])
);

-- CreateTable
CREATE TABLE [dbo].[ec_storefront_products] (
    [storefrontId] NVARCHAR(100) NOT NULL,
    [productId] NVARCHAR(100) NOT NULL,
    [slug] NVARCHAR(200) NOT NULL,
    [isPublished] BIT NOT NULL CONSTRAINT [ec_storefront_products_isPublished_df] DEFAULT 0,
    [displayOrder] INT NOT NULL CONSTRAINT [ec_storefront_products_displayOrder_df] DEFAULT 0,
    [priceOverride] DECIMAL(18,2),
    CONSTRAINT [ec_storefront_products_pkey] PRIMARY KEY CLUSTERED ([storefrontId],[productId]),
    CONSTRAINT [ec_storefront_products_storefrontId_slug_key] UNIQUE NONCLUSTERED ([storefrontId],[slug])
);

-- CreateTable
CREATE TABLE [dbo].[ec_combos] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [slug] NVARCHAR(200) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [description] NVARCHAR(2000),
    [imageUrl] NVARCHAR(1000),
    [price] DECIMAL(18,2) NOT NULL,
    [currency] CHAR(3) NOT NULL CONSTRAINT [ec_combos_currency_df] DEFAULT 'INR',
    [isPublished] BIT NOT NULL CONSTRAINT [ec_combos_isPublished_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_combos_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ec_combos_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_combos_id_storefrontId_key] UNIQUE NONCLUSTERED ([id],[storefrontId]),
    CONSTRAINT [ec_combos_storefrontId_slug_key] UNIQUE NONCLUSTERED ([storefrontId],[slug])
);

-- CreateTable
CREATE TABLE [dbo].[ec_combo_items] (
    [comboId] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [productId] NVARCHAR(100) NOT NULL,
    [quantity] INT NOT NULL CONSTRAINT [ec_combo_items_quantity_df] DEFAULT 1,
    [gramsPerUnit] FLOAT(53) NOT NULL,
    [allocationWeight] DECIMAL(18,6) NOT NULL CONSTRAINT [ec_combo_items_allocationWeight_df] DEFAULT 1,
    [displayOrder] INT NOT NULL CONSTRAINT [ec_combo_items_displayOrder_df] DEFAULT 0,
    CONSTRAINT [ec_combo_items_pkey] PRIMARY KEY CLUSTERED ([comboId],[productId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_flavours] (
    [id] NVARCHAR(100) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    CONSTRAINT [ec_flavours_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_flavours_name_key] UNIQUE NONCLUSTERED ([name])
);

-- CreateTable
CREATE TABLE [dbo].[ec_product_flavours] (
    [productId] NVARCHAR(100) NOT NULL,
    [flavourId] NVARCHAR(100) NOT NULL,
    [score] FLOAT(53) NOT NULL,
    CONSTRAINT [ec_product_flavours_pkey] PRIMARY KEY CLUSTERED ([productId],[flavourId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_orders] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [userId] NVARCHAR(100) NOT NULL,
    [status] VARCHAR(30) NOT NULL CONSTRAINT [ec_orders_status_df] DEFAULT 'PENDING',
    [currency] CHAR(3) NOT NULL CONSTRAINT [ec_orders_currency_df] DEFAULT 'INR',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_orders_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_orders_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_orders_id_storefrontId_key] UNIQUE NONCLUSTERED ([id],[storefrontId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_order_erp_links] (
    [orderId] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [legacyPreOrderId] BIGINT NOT NULL,
    [linkedAt] DATETIME2 NOT NULL CONSTRAINT [ec_order_erp_links_linkedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_order_erp_links_pkey] PRIMARY KEY CLUSTERED ([orderId]),
    CONSTRAINT [ec_order_erp_links_legacyPreOrderId_key] UNIQUE NONCLUSTERED ([legacyPreOrderId]),
    CONSTRAINT [ec_order_erp_links_orderId_storefrontId_key] UNIQUE NONCLUSTERED ([orderId],[storefrontId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_order_erp_line_links] (
    [id] NVARCHAR(100) NOT NULL,
    [orderId] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [orderItemId] NVARCHAR(100) NOT NULL,
    [componentId] NVARCHAR(100),
    [legacySNo] INT NOT NULL,
    CONSTRAINT [ec_order_erp_line_links_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_order_erp_line_links_orderId_legacySNo_key] UNIQUE NONCLUSTERED ([orderId],[legacySNo])
);

-- CreateTable
CREATE TABLE [dbo].[ec_order_items] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [orderId] NVARCHAR(100) NOT NULL,
    [productId] NVARCHAR(100),
    [comboId] NVARCHAR(100),
    [quantity] INT NOT NULL CONSTRAINT [ec_order_items_quantity_df] DEFAULT 1,
    [productName] NVARCHAR(200) NOT NULL,
    [unitPrice] DECIMAL(18,2) NOT NULL,
    CONSTRAINT [ec_order_items_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_order_items_id_storefrontId_key] UNIQUE NONCLUSTERED ([id],[storefrontId]),
    CONSTRAINT [ec_order_items_id_orderId_storefrontId_key] UNIQUE NONCLUSTERED ([id],[orderId],[storefrontId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_order_item_components] (
    [id] NVARCHAR(100) NOT NULL,
    [orderItemId] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [productId] NVARCHAR(100) NOT NULL,
    [productName] NVARCHAR(200) NOT NULL,
    [quantity] INT NOT NULL,
    [gramsPerUnit] FLOAT(53) NOT NULL,
    [allocatedAmountPerCombo] DECIMAL(18,2) NOT NULL,
    [profileJson] NVARCHAR(max) NOT NULL,
    CONSTRAINT [ec_order_item_components_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_order_item_components_orderItemId_productId_key] UNIQUE NONCLUSTERED ([orderItemId],[productId]),
    CONSTRAINT [ec_order_item_components_id_orderItemId_storefrontId_key] UNIQUE NONCLUSTERED ([id],[orderItemId],[storefrontId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_reviews] (
    [id] NVARCHAR(100) NOT NULL,
    [orderItemId] NVARCHAR(100) NOT NULL,
    [stars] INT NOT NULL,
    [comment] NVARCHAR(2000),
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ec_reviews_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_reviews_orderItemId_key] UNIQUE NONCLUSTERED ([orderItemId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_fusions] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [userId] NVARCHAR(100) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_fusions_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_fusions_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_fusions_id_storefrontId_key] UNIQUE NONCLUSTERED ([id],[storefrontId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_fusion_items] (
    [fusionId] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [productId] NVARCHAR(100) NOT NULL,
    [grams] FLOAT(53) NOT NULL,
    [isBase] BIT NOT NULL CONSTRAINT [ec_fusion_items_isBase_df] DEFAULT 0,
    CONSTRAINT [ec_fusion_items_pkey] PRIMARY KEY CLUSTERED ([fusionId],[productId])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_storefront_domains_storefrontId_idx] ON [dbo].[ec_storefront_domains]([storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_storefront_brands_legacyBrandId_idx] ON [dbo].[ec_storefront_brands]([legacyBrandId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_storefront_product_groups_legacyProductGroupId_idx] ON [dbo].[ec_storefront_product_groups]([legacyProductGroupId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_storefront_customers_userId_idx] ON [dbo].[ec_storefront_customers]([userId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_whatsapp_otp_challenges_storefrontId_phoneE164_purpose_createdAt_idx] ON [dbo].[ec_whatsapp_otp_challenges]([storefrontId], [phoneE164], [purpose], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_whatsapp_otp_challenges_expiresAt_idx] ON [dbo].[ec_whatsapp_otp_challenges]([expiresAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_customer_sessions_storefrontId_userId_revokedAt_idx] ON [dbo].[ec_customer_sessions]([storefrontId], [userId], [revokedAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_customer_sessions_expiresAt_idx] ON [dbo].[ec_customer_sessions]([expiresAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_storefront_products_productId_idx] ON [dbo].[ec_storefront_products]([productId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_combo_items_comboId_storefrontId_idx] ON [dbo].[ec_combo_items]([comboId], [storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_combo_items_storefrontId_productId_idx] ON [dbo].[ec_combo_items]([storefrontId], [productId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_product_flavours_flavourId_idx] ON [dbo].[ec_product_flavours]([flavourId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_orders_storefrontId_userId_createdAt_idx] ON [dbo].[ec_orders]([storefrontId], [userId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_order_erp_line_links_orderItemId_orderId_storefrontId_idx] ON [dbo].[ec_order_erp_line_links]([orderItemId], [orderId], [storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_order_erp_line_links_componentId_orderItemId_storefrontId_idx] ON [dbo].[ec_order_erp_line_links]([componentId], [orderItemId], [storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_order_items_orderId_storefrontId_idx] ON [dbo].[ec_order_items]([orderId], [storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_order_items_storefrontId_productId_idx] ON [dbo].[ec_order_items]([storefrontId], [productId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_order_items_comboId_storefrontId_idx] ON [dbo].[ec_order_items]([comboId], [storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_order_item_components_orderItemId_storefrontId_idx] ON [dbo].[ec_order_item_components]([orderItemId], [storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_order_item_components_storefrontId_productId_idx] ON [dbo].[ec_order_item_components]([storefrontId], [productId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_fusions_storefrontId_userId_createdAt_idx] ON [dbo].[ec_fusions]([storefrontId], [userId], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_fusion_items_fusionId_storefrontId_idx] ON [dbo].[ec_fusion_items]([fusionId], [storefrontId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_fusion_items_storefrontId_productId_idx] ON [dbo].[ec_fusion_items]([storefrontId], [productId]);

-- AddForeignKey
ALTER TABLE [dbo].[ec_storefront_domains] ADD CONSTRAINT [ec_storefront_domains_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_storefront_brands] ADD CONSTRAINT [ec_storefront_brands_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_storefront_product_groups] ADD CONSTRAINT [ec_storefront_product_groups_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_customer_legacy_user_links] ADD CONSTRAINT [ec_customer_legacy_user_links_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[ec_customers]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_storefront_customers] ADD CONSTRAINT [ec_storefront_customers_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_storefront_customers] ADD CONSTRAINT [ec_storefront_customers_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[ec_customers]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_whatsapp_otp_challenges] ADD CONSTRAINT [ec_whatsapp_otp_challenges_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_customer_sessions] ADD CONSTRAINT [ec_customer_sessions_storefrontId_userId_fkey] FOREIGN KEY ([storefrontId], [userId]) REFERENCES [dbo].[ec_storefront_customers]([storefrontId],[userId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_storefront_products] ADD CONSTRAINT [ec_storefront_products_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_storefront_products] ADD CONSTRAINT [ec_storefront_products_productId_fkey] FOREIGN KEY ([productId]) REFERENCES [dbo].[ec_product_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_combos] ADD CONSTRAINT [ec_combos_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_combo_items] ADD CONSTRAINT [ec_combo_items_comboId_storefrontId_fkey] FOREIGN KEY ([comboId], [storefrontId]) REFERENCES [dbo].[ec_combos]([id],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_combo_items] ADD CONSTRAINT [ec_combo_items_storefrontId_productId_fkey] FOREIGN KEY ([storefrontId], [productId]) REFERENCES [dbo].[ec_storefront_products]([storefrontId],[productId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_product_flavours] ADD CONSTRAINT [ec_product_flavours_productId_fkey] FOREIGN KEY ([productId]) REFERENCES [dbo].[ec_product_profiles]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_product_flavours] ADD CONSTRAINT [ec_product_flavours_flavourId_fkey] FOREIGN KEY ([flavourId]) REFERENCES [dbo].[ec_flavours]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_orders] ADD CONSTRAINT [ec_orders_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_orders] ADD CONSTRAINT [ec_orders_storefrontId_userId_fkey] FOREIGN KEY ([storefrontId], [userId]) REFERENCES [dbo].[ec_storefront_customers]([storefrontId],[userId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_erp_links] ADD CONSTRAINT [ec_order_erp_links_orderId_storefrontId_fkey] FOREIGN KEY ([orderId], [storefrontId]) REFERENCES [dbo].[ec_orders]([id],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_erp_line_links] ADD CONSTRAINT [ec_order_erp_line_links_orderId_storefrontId_fkey] FOREIGN KEY ([orderId], [storefrontId]) REFERENCES [dbo].[ec_order_erp_links]([orderId],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_erp_line_links] ADD CONSTRAINT [ec_order_erp_line_links_orderItemId_orderId_storefrontId_fkey] FOREIGN KEY ([orderItemId], [orderId], [storefrontId]) REFERENCES [dbo].[ec_order_items]([id],[orderId],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_erp_line_links] ADD CONSTRAINT [ec_order_erp_line_links_componentId_orderItemId_storefrontId_fkey] FOREIGN KEY ([componentId], [orderItemId], [storefrontId]) REFERENCES [dbo].[ec_order_item_components]([id],[orderItemId],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_items] ADD CONSTRAINT [ec_order_items_orderId_storefrontId_fkey] FOREIGN KEY ([orderId], [storefrontId]) REFERENCES [dbo].[ec_orders]([id],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_items] ADD CONSTRAINT [ec_order_items_storefrontId_productId_fkey] FOREIGN KEY ([storefrontId], [productId]) REFERENCES [dbo].[ec_storefront_products]([storefrontId],[productId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_items] ADD CONSTRAINT [ec_order_items_comboId_storefrontId_fkey] FOREIGN KEY ([comboId], [storefrontId]) REFERENCES [dbo].[ec_combos]([id],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_item_components] ADD CONSTRAINT [ec_order_item_components_orderItemId_storefrontId_fkey] FOREIGN KEY ([orderItemId], [storefrontId]) REFERENCES [dbo].[ec_order_items]([id],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_item_components] ADD CONSTRAINT [ec_order_item_components_storefrontId_productId_fkey] FOREIGN KEY ([storefrontId], [productId]) REFERENCES [dbo].[ec_storefront_products]([storefrontId],[productId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_reviews] ADD CONSTRAINT [ec_reviews_orderItemId_fkey] FOREIGN KEY ([orderItemId]) REFERENCES [dbo].[ec_order_items]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_fusions] ADD CONSTRAINT [ec_fusions_storefrontId_fkey] FOREIGN KEY ([storefrontId]) REFERENCES [dbo].[ec_storefronts]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_fusions] ADD CONSTRAINT [ec_fusions_storefrontId_userId_fkey] FOREIGN KEY ([storefrontId], [userId]) REFERENCES [dbo].[ec_storefront_customers]([storefrontId],[userId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_fusion_items] ADD CONSTRAINT [ec_fusion_items_fusionId_storefrontId_fkey] FOREIGN KEY ([fusionId], [storefrontId]) REFERENCES [dbo].[ec_fusions]([id],[storefrontId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_fusion_items] ADD CONSTRAINT [ec_fusion_items_storefrontId_productId_fkey] FOREIGN KEY ([storefrontId], [productId]) REFERENCES [dbo].[ec_storefront_products]([storefrontId],[productId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- New ecommerce tables only. No ERP DDL, indexes, constraints or DML.
ALTER TABLE [dbo].[ec_combo_items] ADD CONSTRAINT [ec_combo_positive_allocation_weight] CHECK ([allocationWeight] > 0);
ALTER TABLE [dbo].[ec_order_item_components] ADD CONSTRAINT [ec_component_nonnegative_allocation] CHECK ([allocatedAmountPerCombo] >= 0);
ALTER TABLE [dbo].[ec_combos] ADD CONSTRAINT [ec_combo_price] CHECK ([price] >= 0);
ALTER TABLE [dbo].[ec_combo_items] ADD CONSTRAINT [ec_combo_component_values] CHECK ([quantity] > 0 AND [gramsPerUnit] > 0);
ALTER TABLE [dbo].[ec_order_items] ADD CONSTRAINT [ec_order_item_single_kind] CHECK (
  ([productId] IS NOT NULL AND [comboId] IS NULL) OR
  ([productId] IS NULL AND [comboId] IS NOT NULL)
);
ALTER TABLE [dbo].[ec_order_item_components] ADD CONSTRAINT [ec_order_component_values] CHECK ([quantity] > 0 AND [gramsPerUnit] > 0 AND ISJSON([profileJson]) = 1);
ALTER TABLE [dbo].[ec_product_profiles] ADD CONSTRAINT [ec_product_score_ranges] CHECK (
  [sweet] BETWEEN 0 AND 10 AND [hot] BETWEEN 0 AND 10 AND
  [salt] BETWEEN 0 AND 10 AND [umami] BETWEEN 0 AND 10 AND
  [strength] BETWEEN 0 AND 10 AND [caloriesPer100g] >= 0
);
ALTER TABLE [dbo].[ec_product_flavours] ADD CONSTRAINT [ec_flavour_score_range] CHECK ([score] BETWEEN 0 AND 10);
ALTER TABLE [dbo].[ec_reviews] ADD CONSTRAINT [ec_review_stars_range] CHECK ([stars] BETWEEN 1 AND 5);
ALTER TABLE [dbo].[ec_order_items] ADD CONSTRAINT [ec_order_item_values] CHECK ([quantity] > 0 AND [unitPrice] >= 0);
ALTER TABLE [dbo].[ec_storefront_products] ADD CONSTRAINT [ec_listing_price] CHECK ([priceOverride] IS NULL OR [priceOverride] >= 0);
ALTER TABLE [dbo].[ec_fusion_items] ADD CONSTRAINT [ec_fusion_positive_grams] CHECK ([grams] > 0);
CREATE UNIQUE NONCLUSTERED INDEX [ec_fusion_one_base] ON [dbo].[ec_fusion_items] ([fusionId]) WHERE [isBase] = 1;
CREATE UNIQUE NONCLUSTERED INDEX [ec_storefront_one_primary_domain] ON [dbo].[ec_storefront_domains] ([storefrontId]) WHERE [isPrimary] = 1;
ALTER TABLE [dbo].[ec_storefront_domains] ADD CONSTRAINT [ec_domain_verified_before_active] CHECK ([isActive] = 0 OR [verifiedAt] IS NOT NULL);
ALTER TABLE [dbo].[ec_customers] ADD CONSTRAINT [ec_customer_phone_format] CHECK (
  LEN([phoneE164]) BETWEEN 9 AND 16 AND LEFT([phoneE164], 1) = '+' AND
  SUBSTRING([phoneE164], 2, 15) NOT LIKE '%[^0-9]%'
);
ALTER TABLE [dbo].[ec_whatsapp_otp_challenges] ADD CONSTRAINT [ec_otp_attempts] CHECK ([attempts] >= 0 AND [maxAttempts] BETWEEN 1 AND 10 AND [attempts] <= [maxAttempts]);
ALTER TABLE [dbo].[ec_whatsapp_otp_challenges] ADD CONSTRAINT [ec_otp_expiry] CHECK ([expiresAt] > [createdAt]);
ALTER TABLE [dbo].[ec_customer_sessions] ADD CONSTRAINT [ec_session_expiry] CHECK ([expiresAt] > [createdAt] AND [idleExpiresAt] <= [expiresAt] AND [idleExpiresAt] > [createdAt]);




COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

