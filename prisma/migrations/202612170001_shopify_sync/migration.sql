CREATE TABLE [dbo].[tbl_ec_shopify_order_sync] (
  [shop] VARCHAR(100) NOT NULL,
  [orderId] VARCHAR(100) NOT NULL,
  [revision] INT NOT NULL CONSTRAINT [shopify_revision_default] DEFAULT 1,
  [state] VARCHAR(20) NOT NULL CONSTRAINT [shopify_state_default] DEFAULT 'PENDING',
  [attempts] INT NOT NULL CONSTRAINT [shopify_attempts_default] DEFAULT 0,
  [availableAt] DATETIME2 NOT NULL CONSTRAINT [shopify_available_default] DEFAULT CURRENT_TIMESTAMP,
  [leaseToken] VARCHAR(64), [leaseExpiresAt] DATETIME2,
  [snapshotJson] NVARCHAR(MAX), [lastError] VARCHAR(60), [syncedAt] DATETIME2,
  CONSTRAINT [tbl_ec_shopify_order_sync_pkey] PRIMARY KEY ([shop], [orderId])
);
CREATE INDEX [tbl_ec_shopify_order_sync_state_availableAt_idx]
  ON [dbo].[tbl_ec_shopify_order_sync] ([state], [availableAt]);
