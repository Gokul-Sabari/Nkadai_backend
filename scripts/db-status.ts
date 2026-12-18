import { getDb, disconnectDb } from '../src/db.js';

try {
  const db = getDb();
  const target = await db.$queryRaw<{ databaseName: string }[]>`SELECT DB_NAME() AS databaseName`;
  const tables = await db.$queryRaw<{ name: string }[]>`SELECT name FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo') AND name LIKE 'tbl[_]ec[_]%' ORDER BY name`;
  console.log(JSON.stringify({ target: target[0], newTableCount: tables.length, tables: tables.map(t => t.name) }, null, 2));
} catch (error) {
  const diagnostic = (error instanceof Error ? error.message : '') + JSON.stringify(error);
  console.error(JSON.stringify({ status: 'unavailable', writesAttempted: false,
    category: /certificate|self.signed|TLS/i.test(diagnostic) ? 'TLS_CERTIFICATE' : /login failed|authentication/i.test(diagnostic) ? 'AUTHENTICATION' : 'CONNECTION_OR_CONFIGURATION',
  }));
  process.exitCode = 1;
} finally { await disconnectDb(); }
