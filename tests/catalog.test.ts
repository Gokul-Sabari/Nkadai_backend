import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({ $queryRaw: vi.fn(), storefront: { findFirst: vi.fn(), findMany: vi.fn() } }));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
import { app } from '../src/app.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { catalogCache } from '../src/platform/cache.js';
beforeEach(() => { vi.resetAllMocks(); catalogCache.clear(); });
const product = { legacyProductId: 9007199254740993n, name: 'Popcorn', productCode: 'POP', price: '49.00',
  brandId: 7, brandName: 'Snacks', productGroupId: 2, productGroupName: 'Food' };
describe('public ERP product catalogue', () => {
  it('lists master records without login, profiles or a storefront', async () => {
    db.$queryRaw.mockResolvedValue([product]);
    const response = await request(app).get('/api/products');
    expect(response.status).toBe(200);
    expect(response.body.items).toEqual([{ ...product, id: '9007199254740993', legacyProductId: '9007199254740993', kind: 'PRODUCT', currency: 'INR' }]);
    expect(db.storefront.findMany).not.toHaveBeenCalled();
    const sql = db.$queryRaw.mock.calls[0][0].strings.join('');
    expect(sql).toContain('FROM dbo.tbl_Product_Master m');
    expect(sql).toContain('m.IsActive = 1');
    expect(sql).toContain('HAVING COUNT(*) = 1');
    expect(sql).not.toContain('tbl_ec_');
    expect(sql).toContain('m.*');
    expect(sql).toContain('pack.Pack_Id = m.Pack_Id');
    expect(sql).toContain('pos.POS_Brand_Id = m.Pos_Brand_Id');
  });
  it('filters by brand before pagination and preserves bigint cursors', async () => {
    db.$queryRaw.mockResolvedValue([product, { ...product, legacyProductId: 9007199254740994n }]);
    const response = await request(app).get('/api/products?brandId=7&limit=1&cursor=9007199254740992');
    expect(response.body.nextCursor).toBe('9007199254740993');
    expect(response.headers['x-next-cursor']).toBe('9007199254740993');
    expect(response.body.items).toHaveLength(1);
    const sql = db.$queryRaw.mock.calls[0][0];
    expect(sql.values).toEqual([2, 9007199254740992n, 7]);
  });
  it('caches reads separately for each brand', async () => {
    db.$queryRaw.mockResolvedValue([]);
    await request(app).get('/api/products?brandId=7');
    await request(app).get('/api/products?brandId=7');
    await request(app).get('/api/products?brandId=8');
    expect(db.$queryRaw).toHaveBeenCalledTimes(2);
    expect((await request(app).get('/api/me')).status).toBe(401);
  });
  it('returns an empty page consistently', async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect((await request(app).get('/api/products')).body).toEqual({ items: [], nextCursor: null, message: 'No data available.' });
  });
  it('rejects invalid filters and cursors before reading the database', async () => {
    for (const query of ['limit=101', 'brandId=abc', 'brandId=0', 'brandId=1.5', 'packId=-1', 'posBrandId=abc', 'cursor=abc', 'cursor=9223372036854775808']) {
      expect((await request(app).get(`/api/products?${query}`)).status).toBe(400);
    }
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
  it('opens product detail using the ERP ID from the list', async () => {
    db.$queryRaw.mockResolvedValue([product]);
    const response = await request(app).get('/api/products/9007199254740993');
    expect(response.status).toBe(200);
    expect(response.body.id).toBe('9007199254740993');
    expect(db.$queryRaw.mock.calls[0][0].values).toContain(9007199254740993n);
  });
  it('returns 404 for missing, inactive or duplicate ERP IDs', async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect((await request(app).get('/api/products/123')).status).toBe(404);
  });
});

describe('full master details', () => {
  it('serializes every original field including bigint, decimal, dates and null joins', async () => {
    db.$queryRaw.mockResolvedValue([{ ...product, Product_Id: product.legacyProductId,
      ERP_Id: 9007199254740995n, Product_Rate: new Prisma.Decimal('49.50'),
      Created_Time: new Date('2026-12-18T00:00:00Z'), Product_Description: 'Example',
      packName: null, packCompanyId: null, posBrandName: null }]);
    const response = await request(app).get('/api/products');
    expect(response.status).toBe(200);
    expect(response.body.items[0]).toMatchObject({ Product_Id: '9007199254740993',
      ERP_Id: '9007199254740995', Product_Rate: '49.5', Created_Time: '2026-12-18T00:00:00.000Z',
      Product_Description: 'Example', packName: null, packCompanyId: null, posBrandName: null });
  });
  it('parameterizes pack and POS brand filters and separates their cache entries', async () => {
    db.$queryRaw.mockResolvedValue([]);
    await request(app).get('/api/products?brandId=7&packId=2&posBrandId=3');
    expect(db.$queryRaw.mock.calls[0][0].values).toEqual([31, 7, 2, 3]);
    await request(app).get('/api/products?brandId=7&packId=4&posBrandId=3');
    await request(app).get('/api/products?brandId=7&packId=4&posBrandId=5');
    expect(db.$queryRaw).toHaveBeenCalledTimes(3);
  });
});
