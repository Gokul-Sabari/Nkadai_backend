import { Prisma } from '../../generated/prisma/client.js';

// Legacy master keys are not constrained. Only unambiguous matches enrich a
// purchase, preventing joins from duplicating invoices, stock rows or totals.
export const deliveryMasterFields = Prisma.sql`
  retailer.name AS retailerName, retailer.code AS retailerCode,
  branch.name AS branchName, branch.code AS branchCode,
  voucher.name AS voucherTypeName, person.name AS deliveryPersonName,
  deliveryStatus.name AS deliveryStatusName, cancelStatus.name AS cancelStatusName`;

export const deliveryMasterJoins = Prisma.sql`
  LEFT JOIN (SELECT Retailer_Id, MIN(Retailer_Name) AS name, MIN(Retailer_Code) AS code
    FROM dbo.tbl_Retailers_Master GROUP BY Retailer_Id HAVING COUNT(*) = 1) retailer ON retailer.Retailer_Id = g.Retailer_Id
  LEFT JOIN (SELECT BranchId, MIN(BranchName) AS name, MIN(BranchCode) AS code
    FROM dbo.tbl_Branch_Master GROUP BY BranchId HAVING COUNT(*) = 1) branch ON branch.BranchId = g.Branch_Id
  LEFT JOIN (SELECT Vocher_Type_Id, MIN(Voucher_Type) AS name
    FROM dbo.tbl_Voucher_Type GROUP BY Vocher_Type_Id HAVING COUNT(*) = 1) voucher ON voucher.Vocher_Type_Id = TRY_CONVERT(int, g.Voucher_Type)
  LEFT JOIN (SELECT Emp_Id, MIN(Emp_Name) AS name
    FROM dbo.tbl_Employee_Master GROUP BY Emp_Id HAVING COUNT(*) = 1) person ON person.Emp_Id = g.Delivery_Person_Id
  LEFT JOIN (SELECT Status_Id, MIN(Status) AS name
    FROM dbo.tbl_Status GROUP BY Status_Id HAVING COUNT(*) = 1) deliveryStatus ON deliveryStatus.Status_Id = g.Delivery_Status
  LEFT JOIN (SELECT Status_Id, MIN(Status) AS name
    FROM dbo.tbl_Status GROUP BY Status_Id HAVING COUNT(*) = 1) cancelStatus ON cancelStatus.Status_Id = TRY_CONVERT(int, g.Cancel_status)`;

export const deliveryStockMasterFields = Prisma.sql`
  product.name AS productName, product.code AS productCode, product.description AS productDescription,
  product.imageName AS productImageName, product.imagePath AS productImagePath,
  product.brandId, brand.name AS brandName, product.productGroupId, productGroup.name AS productGroupName,
  product.packId, pack.name AS packName, product.posBrandId, posBrand.name AS posBrandName,
  warehouse.name AS godownName, unit.name AS unitName,
  actUnit.name AS actualUnitName, altUnit.name AS alternateActualUnitName, productUnit.name AS productUnitName`;

export const deliveryStockMasterJoins = Prisma.sql`
  LEFT JOIN (SELECT Product_Id, MIN(Product_Name) AS name, MIN(Product_Code) AS code,
    MIN(Product_Description) AS description, MIN(Product_Image_Name) AS imageName, MIN(Product_Image_Path) AS imagePath,
    MIN(Brand) AS brandId, MIN(Product_Group) AS productGroupId, MIN(Pack_Id) AS packId,
    MIN(Pos_Brand_Id) AS posBrandId, MIN(UOM_Id) AS unitId
    FROM dbo.tbl_Product_Master GROUP BY Product_Id HAVING COUNT(*) = 1) product ON product.Product_Id = s.Item_Id
  LEFT JOIN (SELECT Brand_Id, MIN(Brand_Name) AS name
    FROM dbo.tbl_Brand_Master GROUP BY Brand_Id HAVING COUNT(*) = 1) brand ON brand.Brand_Id = product.brandId
  LEFT JOIN (SELECT Pro_Group_Id, MIN(Pro_Group) AS name
    FROM dbo.tbl_Product_Group GROUP BY Pro_Group_Id HAVING COUNT(*) = 1) productGroup ON productGroup.Pro_Group_Id = product.productGroupId
  LEFT JOIN (SELECT Pack_Id, MIN(Pack) AS name
    FROM dbo.tbl_Pack_Master GROUP BY Pack_Id HAVING COUNT(*) = 1) pack ON pack.Pack_Id = product.packId
  LEFT JOIN (SELECT POS_Brand_Id, MIN(POS_Brand_Name) AS name
    FROM dbo.tbl_POS_Brand GROUP BY POS_Brand_Id HAVING COUNT(*) = 1) posBrand ON posBrand.POS_Brand_Id = product.posBrandId
  LEFT JOIN (SELECT Godown_Id, MIN(Godown_Name) AS name
    FROM dbo.tbl_Godown_Master GROUP BY Godown_Id HAVING COUNT(*) = 1) warehouse ON warehouse.Godown_Id = s.GoDown_Id
  LEFT JOIN (SELECT Unit_Id, MIN(Units) AS name
    FROM dbo.tbl_UOM GROUP BY Unit_Id HAVING COUNT(*) = 1) unit ON unit.Unit_Id = s.Unit_Id
  LEFT JOIN (SELECT Unit_Id, MIN(Units) AS name
    FROM dbo.tbl_UOM GROUP BY Unit_Id HAVING COUNT(*) = 1) actUnit ON actUnit.Unit_Id = s.Act_unit_Id
  LEFT JOIN (SELECT Unit_Id, MIN(Units) AS name
    FROM dbo.tbl_UOM GROUP BY Unit_Id HAVING COUNT(*) = 1) altUnit ON altUnit.Unit_Id = s.Alt_Act_Unit_Id
  LEFT JOIN (SELECT Unit_Id, MIN(Units) AS name
    FROM dbo.tbl_UOM GROUP BY Unit_Id HAVING COUNT(*) = 1) productUnit ON productUnit.Unit_Id = product.unitId`;
