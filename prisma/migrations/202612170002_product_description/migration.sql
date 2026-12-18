-- Ecommerce descriptions belong to the product profile; ERP masters remain unchanged.
ALTER TABLE [dbo].[tbl_ec_product_profiles] ADD [description] NVARCHAR(4000) NULL;
