import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ product: { findMany: vi.fn() }, $queryRaw: vi.fn(), combo: { findMany: vi.fn() } }));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
import { app } from '../src/app.js';
import { catalogCache } from '../src/platform/cache.js';
beforeEach(() => { vi.resetAllMocks(); catalogCache.clear(); });
describe('bounded public catalogue', () => {
  it('limits database reads and exposes a continuation cursor', async () => {
    db.product.findMany.mockResolvedValue([{ id: 'a', legacyProductId: 1n }, { id: 'b', legacyProductId: 2n }]);
    db.$queryRaw.mockResolvedValue([{ id: 'a', sellingPrice: '49.00' }]);
    const response = await request(app).get('/api/products?storefrontId=store-a&limit=1');
    expect(response.status).toBe(200);
    expect(response.headers['x-next-cursor']).toBe('a');
    expect(response.body).toMatchObject([{ id: 'a', price: '49.00', legacyProductId: '1' }]);
    expect(db.product.findMany.mock.calls[0][0].take).toBe(2);
  });
  it('uses cached catalogue reads without caching authentication', async () => {
    db.product.findMany.mockResolvedValue([]);
    await request(app).get('/api/products?storefrontId=store-a');
    await request(app).get('/api/products?storefrontId=store-a');
    expect(db.product.findMany).toHaveBeenCalledTimes(1);
    expect((await request(app).get('/api/me')).status).toBe(401);
  });
  it('rejects excessive page sizes before reaching the database', async () => {
    expect((await request(app).get('/api/products?storefrontId=store-a&limit=100000')).status).toBe(400);
    expect(db.product.findMany).not.toHaveBeenCalled();
  });
});
