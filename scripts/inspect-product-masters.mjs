import { readMasterProducts, masterProduct } from '../dist/modules/catalog/erp-products.js';
import { getDb, disconnectDb } from '../dist/db.js';
try {
 const columns = await getDb().$queryRaw`SELECT t.name AS tableName, c.name AS columnName, ty.name AS typeName FROM sys.tables t JOIN sys.columns c ON c.object_id=t.object_id JOIN sys.types ty ON ty.user_type_id=c.user_type_id WHERE t.schema_id=SCHEMA_ID('dbo') AND t.name IN ('tbl_Product_Master','tbl_Pack_Master','tbl_POS_Brand') ORDER BY t.name,c.column_id`;
 const rows = await readMasterProducts(2);
 const item = rows[0] ? masterProduct(rows[0]) : null;
 const missingColumns = item ? columns.filter(c => c.tableName === 'tbl_Product_Master' && !(c.columnName in item)).map(c => c.columnName) : [];
 if (item) {
   JSON.stringify(item);
   await readMasterProducts(1, undefined, undefined, String(rows[0].legacyProductId));
   await readMasterProducts(1, undefined, undefined, undefined, item.Pack_Id ?? undefined, item.Pos_Brand_Id ?? undefined);
 }
 console.log(JSON.stringify({ rowsRead: rows.length, missingColumns, jsonSerialization: 'passed', masterColumns: columns.length }));
 if (missingColumns.length) process.exitCode = 1;
} catch { console.error('Metadata inspection failed: database connection unavailable'); process.exitCode=1; }
finally { await disconnectDb(); }
