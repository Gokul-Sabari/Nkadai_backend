import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const adminToken = 'administrator-test-secret-at-least-32-characters';
const db = vi.hoisted(() => ({
  storefrontBrand: { findUnique: vi.fn() }, customerPreference: { upsert: vi.fn(), findUnique: vi.fn() },
  $queryRaw: vi.fn(), $transaction: vi.fn(), review: { findMany: vi.fn() },
  product: { findMany: vi.fn(), upsert: vi.fn() }, fusion: { findFirst: vi.fn(), update: vi.fn() }, fusionItem: { deleteMany: vi.fn() },
}));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
vi.mock('../src/auth.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/auth.js')>(),
  authenticate: vi.fn(async () => ({ userId: 'customer-a', storefrontId: 'store-a' })),
}));
vi.mock('../src/platform/config.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/platform/config.js')>();
  return { config: { ...actual.config, ADMIN_API_TOKEN: 'administrator-test-secret-at-least-32-characters' } };
});
import { app } from '../src/app.js';
import { invalidateProfiles } from '../src/modules/profiles/service.js';

beforeEach(() => { vi.resetAllMocks(); invalidateProfiles(); db.$transaction.mockImplementation(fn => fn(db)); });
describe('brand preferences, recipe ownership and administrator boundaries', () => {
  it('stores explicit brand preferences under session ownership and keeps calculated estimates separate', async () => {
    db.storefrontBrand.findUnique.mockResolvedValue({ legacyBrandId: 10 });
    db.customerPreference.upsert.mockResolvedValue({ sweet: 7, healthNotes: 'Customer-entered note' });
    db.$queryRaw.mockResolvedValue([]);
    const response = await request(app).patch('/api/me/profiles/10').send({ sweet: 7, healthNotes: 'Customer-entered note' });
    expect(response.status).toBe(200);
    expect(response.body.preferences.sweet).toBe(7);
    expect(response.body.calculated.profile).toBeNull();
    expect(db.customerPreference.upsert.mock.calls[0][0].where.storefrontId_userId_legacyBrandId).toEqual({ storefrontId: 'store-a', userId: 'customer-a', legacyBrandId: 10 });
  });
  it('does not create preferences for an unconfigured brand', async () => {
    db.storefrontBrand.findUnique.mockResolvedValue(null);
    expect((await request(app).patch('/api/me/profiles/10').send({ sweet: 7 })).status).toBe(404);
    expect(db.customerPreference.upsert).not.toHaveBeenCalled();
  });
  it('rejects invalid preference scores and injected customer IDs', async () => {
    expect((await request(app).patch('/api/me/profiles/10').send({ sweet: 11 })).status).toBe(400);
    expect((await request(app).patch('/api/me/profiles/10').send({ userId: 'other', sweet: 5 })).status).toBe(400);
    expect(db.customerPreference.upsert).not.toHaveBeenCalled();
  });
  it('cannot replace another customer recipe', async () => {
    db.product.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    db.fusion.findFirst.mockResolvedValue(null);
    const response = await request(app).put('/api/me/creations/another-recipe').send({ name: 'Changed', items: [
      { productId: 'a', grams: 50, isBase: true }, { productId: 'b', grams: 20, isBase: false },
    ] });
    expect(response.status).toBe(404);
    expect(db.fusion.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'another-recipe', userId: 'customer-a', storefrontId: 'store-a' });
    expect(db.fusionItem.deleteMany).not.toHaveBeenCalled();
  });
  it('requires the distinct administrator credential for catalogue writes', async () => {
    expect((await request(app).put('/api/admin/products').send({})).status).toBe(401);
    expect((await request(app).put('/api/admin/products').set('Authorization', `Bearer ${'a'.repeat(43)}`).send({})).status).toBe(401);
    expect(db.product.upsert).not.toHaveBeenCalled();
  });
  it('rejects nonexistent ERP products rather than seeding fabricated masters', async () => {
    db.$queryRaw.mockResolvedValue([]);
    const response = await request(app).put('/api/admin/products').set('Authorization', `Bearer ${adminToken}`).send({
      legacyProductId: '999', slug: 'popcorn', name: 'Popcorn', sweet: 3, hot: 2, salt: 3, umami: 7, strength: 6.6, caloriesPer100g: 380,
    });
    expect(response.status).toBe(409);
    expect(db.product.upsert).not.toHaveBeenCalled();
  });
  it('bounds bodies and returns traceable unknown-route errors', async () => {
    expect((await request(app).post('/api/auth/otp/request').send({ phone: 'a'.repeat(70000) })).status).toBe(413);
    const missing = await request(app).get('/unknown-route');
    expect(missing.status).toBe(404);
    expect(missing.body.requestId).toBeTruthy();
  });
});
