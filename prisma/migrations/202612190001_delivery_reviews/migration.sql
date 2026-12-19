BEGIN TRY
BEGIN TRAN;
CREATE TABLE [dbo].[tbl_ec_delivery_reviews] (
  [id] NVARCHAR(100) NOT NULL,
  [storefrontId] NVARCHAR(100) NOT NULL,
  [userId] NVARCHAR(100) NOT NULL,
  [deliveryId] BIGINT NOT NULL,
  [deliveryStockId] BIGINT NOT NULL,
  [legacyProductId] INT NOT NULL,
  [stars] INT NOT NULL,
  [comment] NVARCHAR(2000) NULL,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [tbl_ec_delivery_reviews_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL,
  CONSTRAINT [tbl_ec_delivery_reviews_pkey] PRIMARY KEY ([id]),
  CONSTRAINT [tbl_ec_delivery_reviews_storefrontId_userId_deliveryStockId_key] UNIQUE ([storefrontId], [userId], [deliveryStockId]),
  CONSTRAINT [tbl_ec_delivery_reviews_stars_check] CHECK ([stars] BETWEEN 1 AND 5),
  CONSTRAINT [tbl_ec_delivery_reviews_storefrontId_userId_fkey] FOREIGN KEY ([storefrontId], [userId])
    REFERENCES [dbo].[tbl_ec_storefront_customers] ([storefrontId], [userId]) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE INDEX [tbl_ec_delivery_reviews_legacyProductId_idx] ON [dbo].[tbl_ec_delivery_reviews] ([legacyProductId]);
COMMIT TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  THROW;
END CATCH;
