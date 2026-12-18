BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[ec_customer_preferences] (
    [storefrontId] NVARCHAR(100) NOT NULL,
    [userId] NVARCHAR(100) NOT NULL,
    [legacyBrandId] INT NOT NULL,
    [sweet] FLOAT(53),
    [hot] FLOAT(53),
    [salt] FLOAT(53),
    [umami] FLOAT(53),
    [strength] FLOAT(53),
    [healthNotes] NVARCHAR(2000),
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ec_customer_preferences_pkey] PRIMARY KEY CLUSTERED ([storefrontId],[userId],[legacyBrandId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_order_submissions] (
    [id] NVARCHAR(100) NOT NULL,
    [orderId] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [userId] NVARCHAR(100) NOT NULL,
    [requestKey] VARCHAR(100) NOT NULL,
    [payloadDigest] CHAR(64) NOT NULL,
    [quoteId] NVARCHAR(100) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_order_submissions_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_order_submissions_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_order_submissions_orderId_key] UNIQUE NONCLUSTERED ([orderId]),
    CONSTRAINT [ec_order_submissions_quoteId_key] UNIQUE NONCLUSTERED ([quoteId]),
    CONSTRAINT [ec_order_submissions_storefrontId_userId_requestKey_key] UNIQUE NONCLUSTERED ([storefrontId],[userId],[requestKey]),
    CONSTRAINT [ec_order_submissions_orderId_storefrontId_userId_key] UNIQUE NONCLUSTERED ([orderId],[storefrontId],[userId])
);

-- CreateTable
CREATE TABLE [dbo].[ec_checkout_quotes] (
    [id] NVARCHAR(100) NOT NULL,
    [storefrontId] NVARCHAR(100) NOT NULL,
    [userId] NVARCHAR(100) NOT NULL,
    [currency] CHAR(3) NOT NULL CONSTRAINT [ec_checkout_quotes_currency_df] DEFAULT 'INR',
    [subtotal] DECIMAL(18,2) NOT NULL,
    [payloadJson] NVARCHAR(max) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_checkout_quotes_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ec_checkout_quotes_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[ec_outbox_tasks] (
    [id] NVARCHAR(100) NOT NULL,
    [kind] VARCHAR(40) NOT NULL,
    [aggregateId] NVARCHAR(100) NOT NULL,
    [payloadJson] NVARCHAR(max) NOT NULL,
    [state] VARCHAR(20) NOT NULL CONSTRAINT [ec_outbox_tasks_state_df] DEFAULT 'PENDING',
    [attempts] INT NOT NULL CONSTRAINT [ec_outbox_tasks_attempts_df] DEFAULT 0,
    [availableAt] DATETIME2 NOT NULL CONSTRAINT [ec_outbox_tasks_availableAt_df] DEFAULT CURRENT_TIMESTAMP,
    [leaseToken] VARCHAR(64),
    [leaseExpiresAt] DATETIME2,
    [lastErrorCode] VARCHAR(60),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ec_outbox_tasks_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [completedAt] DATETIME2,
    CONSTRAINT [ec_outbox_tasks_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ec_outbox_tasks_kind_aggregateId_key] UNIQUE NONCLUSTERED ([kind],[aggregateId])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_checkout_quotes_expiresAt_idx] ON [dbo].[ec_checkout_quotes]([expiresAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_outbox_tasks_state_availableAt_createdAt_idx] ON [dbo].[ec_outbox_tasks]([state], [availableAt], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_whatsapp_otp_challenges_storefrontId_requestIpHash_createdAt_idx] ON [dbo].[ec_whatsapp_otp_challenges]([storefrontId], [requestIpHash], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_orders_storefrontId_userId_createdAt_id_idx] ON [dbo].[ec_orders]([storefrontId], [userId], [createdAt], [id]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_orders_storefrontId_userId_status_idx] ON [dbo].[ec_orders]([storefrontId], [userId], [status]);

-- CreateIndex
ALTER TABLE [dbo].[ec_orders] ADD CONSTRAINT [ec_orders_id_storefrontId_userId_key] UNIQUE NONCLUSTERED ([id], [storefrontId], [userId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ec_fusions_storefrontId_userId_createdAt_id_idx] ON [dbo].[ec_fusions]([storefrontId], [userId], [createdAt], [id]);

-- AddForeignKey
ALTER TABLE [dbo].[ec_customer_preferences] ADD CONSTRAINT [ec_customer_preferences_storefrontId_userId_fkey] FOREIGN KEY ([storefrontId], [userId]) REFERENCES [dbo].[ec_storefront_customers]([storefrontId],[userId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_submissions] ADD CONSTRAINT [ec_order_submissions_orderId_storefrontId_userId_fkey] FOREIGN KEY ([orderId], [storefrontId], [userId]) REFERENCES [dbo].[ec_orders]([id],[storefrontId],[userId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_order_submissions] ADD CONSTRAINT [ec_order_submissions_quoteId_fkey] FOREIGN KEY ([quoteId]) REFERENCES [dbo].[ec_checkout_quotes]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ec_checkout_quotes] ADD CONSTRAINT [ec_checkout_quotes_storefrontId_userId_fkey] FOREIGN KEY ([storefrontId], [userId]) REFERENCES [dbo].[ec_storefront_customers]([storefrontId],[userId]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Additional business constraints; only new ec_* tables are changed.
ALTER TABLE [dbo].[ec_customer_preferences] ADD CONSTRAINT [ec_preference_score_ranges] CHECK (
 ([sweet] IS NULL OR [sweet] BETWEEN 0 AND 10) AND ([hot] IS NULL OR [hot] BETWEEN 0 AND 10) AND
 ([salt] IS NULL OR [salt] BETWEEN 0 AND 10) AND ([umami] IS NULL OR [umami] BETWEEN 0 AND 10) AND
 ([strength] IS NULL OR [strength] BETWEEN 0 AND 10) AND [legacyBrandId] > 0);
ALTER TABLE [dbo].[ec_checkout_quotes] ADD CONSTRAINT [ec_quote_payload_valid] CHECK (ISJSON([payloadJson]) = 1 AND [subtotal] >= 0 AND [expiresAt] > [createdAt]);
ALTER TABLE [dbo].[ec_outbox_tasks] ADD CONSTRAINT [ec_outbox_valid] CHECK (
 ISJSON([payloadJson]) = 1 AND [attempts] BETWEEN 0 AND 8 AND [state] IN ('PENDING','PROCESSING','COMPLETED','DEAD') AND
 (([state] = 'PROCESSING' AND [leaseToken] IS NOT NULL AND [leaseExpiresAt] IS NOT NULL) OR
  ([state] <> 'PROCESSING' AND [leaseToken] IS NULL AND [leaseExpiresAt] IS NULL)));

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
