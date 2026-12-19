import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('ERP preservation', () => {
  it('limits the entire migration to creating and constraining new ec tables', () => {
    const sql = readFileSync(new URL('../prisma/migrations/202612150001_initial/migration.sql', import.meta.url), 'utf8');
    const tables = [...sql.matchAll(/(?:CREATE TABLE|ALTER TABLE|REFERENCES)\s+\[dbo\]\.\[([^\]]+)\]/gi)].map(match => match[1]);
    expect(tables.length).toBeGreaterThan(20);
    expect(tables.every(table => table.startsWith('ec_'))).toBe(true);
    expect(sql).not.toMatch(/\b(?:DROP|TRUNCATE|DELETE|INSERT|UPDATE)\s+(?:TABLE\s+)?(?:\[dbo\]\.)?\[tbl_/i);
    expect(sql).not.toMatch(/tbl_Product_Master|tbl_Users|tbl_Brand_Master|tbl_Product_Group|tbl_Sales_Whats_up_|tbl_ERP_Expence_Master/);
  });
  it('keeps every additive migration confined to ec tables', () => {
    const root = new URL('../prisma/migrations/', import.meta.url);
    for (const entry of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
      const sql = readFileSync(new URL(`${entry.name}/migration.sql`, root), 'utf8');
      const touched = [...sql.matchAll(/(?:CREATE TABLE|ALTER TABLE|REFERENCES|ON)\s+\[dbo\]\.\[([^\]]+)\]/gi)].map(match => match[1]);
      expect(touched.every(name => /^(?:tbl_)?ec_/.test(name))).toBe(true);
      expect(sql).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM)\s+/i);
    }
  });
  it('renames only ecommerce tables and maps every Prisma model to the new names', () => {
    const read = (path: string) => readFileSync(new URL(`../prisma/${path}`, import.meta.url), 'utf8');
    const sql = read('migrations/202612150003_rename_tables/migration.sql');
    const renames = [...sql.matchAll(/^EXEC sp_rename N'dbo\.([^']+)', N'([^']+)', N'(?:OBJECT|INDEX)';$/gm)].map(match => [match[1], match[2]]);
    expect(renames).toHaveLength(sql.match(/sp_rename/g)!.length);
    for (const [from, to] of renames) {
      expect(from).toMatch(/^ec_/);
      expect(to).toBe(`tbl_${from.split('.').at(-1)}`);
    }
    const mapped = [...read('schema.prisma').matchAll(/@@map\("([^"]+)"\)/g)].map(match => match[1]);
    expect(mapped).toHaveLength(29);
    const renamed = new Set(renames.map(([, to]) => to));
    // Tables introduced after the rename migration are created under their final names.
    const laterSql = read('migrations/202612170001_shopify_sync/migration.sql') + read('migrations/202612190001_delivery_reviews/migration.sql');
    const created = new Set([...laterSql.matchAll(/CREATE TABLE\s+\[dbo\]\.\[([^\]]+)\]/gi)].map(match => match[1]));
    expect(mapped.every(name => name.startsWith('tbl_ec_') && (renamed.has(name) || created.has(name)))).toBe(true);
  });
});
