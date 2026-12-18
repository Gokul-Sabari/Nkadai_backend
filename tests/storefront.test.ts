import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  storefrontCustomer: { findFirst: vi.fn() },
  product: { findMany: vi.fn() },
  review: { findMany: vi.fn() },
  fusion: { create: vi.fn() },
}));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
vi.mock('../src/auth.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/auth.js')>();
  return { ...actual, authenticate: vi.fn(async () => ({ userId: 'customer-a', storefrontId: 'store-a' })) };
});
import { app } from '../src/app.js';

const input = {
  storefrontId: 'store-a', userId: 'customer-a', name: 'Recipe',
  items: [{ productId: 'a', grams: 50, isBase: true }, { productId: 'b', grams: 20, isBase: false }],
};
const profile = { sweet: 3, hot: 2, salt: 3, umami: 7, strength: 6.6, caloriesPer100g: 380, flavours: [] };
beforeEach(() => vi.resetAllMocks());

describe('storefront boundaries in fusion operations', () => {
  it('rejects customers without active membership before fetching products', async () => {
    db.storefrontCustomer.findFirst.mockResolvedValue(null);
    const result = await request(app).post('/api/fusions/preview').send(input);
    expect(result.status).toBe(404);
    expect(db.product.findMany).not.toHaveBeenCalled();
    expect(db.storefrontCustomer.findFirst).toHaveBeenCalledWith({ where: {
      storefrontId: 'store-a', userId: 'customer-a', isActive: true,
      user: { isActive: true }, storefront: { isActive: true },
    } });
  });

  it('requires every product to be published within the same storefront', async () => {
    db.storefrontCustomer.findFirst.mockResolvedValue({ isActive: true });
    db.product.findMany.mockResolvedValue([{ id: 'a', ...profile }]);
    const result = await request(app).post('/api/fusions/preview').send(input);
    expect(result.status).toBe(404);
    expect(db.product.findMany.mock.calls[0][0].where.listings).toEqual({ some: { storefrontId: 'store-a', isPublished: true } });
    expect(db.fusion.create).not.toHaveBeenCalled();
  });

  it('saves the store on each ingredient and scopes preference reviews', async () => {
    db.storefrontCustomer.findFirst.mockResolvedValue({ isActive: true });
    db.product.findMany.mockResolvedValue([{ id: 'a', ...profile }, { id: 'b', ...profile }]);
    db.review.findMany.mockResolvedValue([]);
    db.fusion.create.mockResolvedValue({ id: 'fusion-a' });
    const result = await request(app).post('/api/fusions').send(input);
    expect(result.status).toBe(201);
    expect(db.review.findMany.mock.calls[0][0].where.orderItem.order).toEqual({ storefrontId: 'store-a', userId: 'customer-a', status: 'COMPLETED', erpLink: { is: { lines: { some: {} } } } });
    expect(db.fusion.create.mock.calls[0][0].data.items.create).toEqual(input.items.map(item => ({ ...item, storefrontId: 'store-a' })));
  });
});
