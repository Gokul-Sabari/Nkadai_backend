import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  product: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
  storefront: { findMany: vi.fn(), findFirst: vi.fn() }, flavour: { findMany: vi.fn(), upsert: vi.fn() },
  productFlavour: { deleteMany: vi.fn(), create: vi.fn() },
  combo: { findFirst: vi.fn() }, order: { findMany: vi.fn(), findFirst: vi.fn() },
  fusion: { findFirst: vi.fn(), create: vi.fn(), delete: vi.fn(), update: vi.fn() }, fusionItem: { deleteMany: vi.fn() },
  review: { findMany: vi.fn() }, $queryRaw: vi.fn(), $transaction: vi.fn(),
}));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
vi.mock('../src/auth.js', async importOriginal => ({ ...await importOriginal<typeof import('../src/auth.js')>(),
  authenticate: vi.fn(async () => ({ userId: 'customer-a', storefrontId: 'store-a' })),
}));
vi.mock('../src/platform/config.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/platform/config.js')>();
  return { config: { ...actual.config, ADMIN_API_TOKEN: 'administrator-test-secret-at-least-32-characters' } };
});
import { app } from '../src/app.js';
import { catalogCache } from '../src/platform/cache.js';
import { invalidateProfiles } from '../src/modules/profiles/service.js';

const admin = 'Bearer administrator-test-secret-at-least-32-characters';
const a = { id: 'a', legacyProductId: 123n, name: 'A', description: 'Caramel popcorn', sweet: 8, hot: 0, salt: 2, umami: 2,
  strength: 6, caloriesPer100g: 400, flavours: [{ score: 9, flavour: { name: 'caramel' } }] };
const b = { id: 'b', legacyProductId: 124n, name: 'B', description: null, sweet: 2, hot: 4, salt: 6, umami: 2,
  strength: 2, caloriesPer100g: 500, flavours: [{ score: 8, flavour: { name: 'cheesy' } }] };
const recipe = { name: 'My mix', items: [{ productId: 'a', grams: 75, isBase: true }, { productId: 'b', grams: 25, isBase: false }] };
beforeEach(() => {
  vi.resetAllMocks(); catalogCache.clear(); invalidateProfiles();
  db.$transaction.mockImplementation(fn => fn(db)); db.review.findMany.mockResolvedValue([]);
  db.storefront.findFirst.mockResolvedValue({ id: 'store-a' });
});

describe('ERP catalogue and descriptions', () => {
  it('discovers only active stores and paginates flavour names by storefront', async () => {
    db.storefront.findMany.mockResolvedValue([{ id: 'store-a', slug: 'nkadai', name: 'Nkadai' }]);
    const stores = await request(app).get('/api/storefronts?slug=nkadai');
    expect(stores.status).toBe(200); expect(stores.body.items[0].id).toBe('store-a');
    expect(db.storefront.findMany.mock.calls[0][0].where).toMatchObject({ slug: 'nkadai', isActive: true });
    db.flavour.findMany.mockResolvedValue([{ id: 'f1', name: 'caramel' }, { id: 'f2', name: 'cheesy' }]);
    const flavours = await request(app).get('/api/flavours?storefrontId=store-a&limit=1');
    expect(flavours.body.items).toEqual([{ id: 'f1', name: 'caramel' }]);
    expect(flavours.headers['x-next-cursor']).toBe('f1');
    expect(db.flavour.findMany.mock.calls[0][0].where.products.some.product.listings.some).toMatchObject({ storefrontId: 'store-a', isPublished: true });
  });
  it('returns description, exact string ERP ID and decimal string selling price', async () => {
    db.product.findFirst.mockResolvedValue({ ...a, legacyProductId: 9007199254740993n });
    db.$queryRaw.mockResolvedValue([{ sellingPrice: '49.00', masterPrice: '50.00' }]);
    const result = await request(app).get('/api/products/a?storefrontId=store-a');
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ id: 'a', legacyProductId: '9007199254740993', description: 'Caramel popcorn', price: '49.00', kind: 'PRODUCT' });
    expect(db.product.findFirst.mock.calls[0][0].where.listings.some).toMatchObject({ storefrontId: 'store-a', isPublished: true, storefront: { isActive: true } });
  });
  it('does not expose unpublished or inactive/ambiguous ERP products', async () => {
    db.product.findFirst.mockResolvedValue(null);
    expect((await request(app).get('/api/products/a?storefrontId=other-store')).status).toBe(404);
    db.product.findFirst.mockResolvedValue(a); db.$queryRaw.mockResolvedValue([{ sellingPrice: 1 }, { sellingPrice: 2 }]);
    expect((await request(app).get('/api/products/a?storefrontId=store-a')).status).toBe(404);
    db.$queryRaw.mockResolvedValue([]);
    expect((await request(app).get('/api/products/a?storefrontId=store-a')).status).toBe(404);
  });
  it('updates and clears descriptions without changing ERP facts or taste data', async () => {
    const url = '/api/admin/products/a/description';
    expect((await request(app).patch(url).send({ description: 'New description' })).status).toBe(401);
    db.product.updateMany.mockResolvedValue({ count: 1 });
    expect((await request(app).patch(url).set('Authorization', admin).send({ description: '  New description  ' })).body)
      .toEqual({ id: 'a', description: 'New description' });
    expect(db.product.updateMany.mock.calls[0][0].data).toEqual({ description: 'New description' });
    expect((await request(app).patch(url).set('Authorization', admin).send({ description: null })).status).toBe(200);
    expect((await request(app).patch(url).set('Authorization', admin).send({ description: 'x'.repeat(4001) })).status).toBe(400);
    expect((await request(app).patch(url).set('Authorization', admin).send({ description: 'x', sweet: 5 })).status).toBe(400);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
  it('creates ERP-linked product metadata with descriptions and flavours through normal admin API', async () => {
    db.$queryRaw.mockResolvedValue([{ id: 123n }]);
    db.product.upsert.mockResolvedValue(a); db.flavour.upsert.mockResolvedValue({ id: 'flavour-a' });
    const result = await request(app).put('/api/admin/products').set('Authorization', admin).send({
      legacyProductId: '123', slug: 'caramel-popcorn', name: 'A', description: 'Caramel popcorn', sweet: 8, hot: 0, salt: 2,
      umami: 2, strength: 6, caloriesPer100g: 400, flavours: [{ name: 'caramel', score: 9 }],
    });
    expect(result.status).toBe(200); expect(result.body.description).toBe('Caramel popcorn');
    expect(db.product.upsert.mock.calls[0][0].update.description).toBe('Caramel popcorn');
    expect(db.productFlavour.create).toHaveBeenCalledWith({ data: { productId: 'a', flavourId: 'flavour-a', score: 9 } });
  });
  it('lists real ERP IDs for onboarding while preserving bigint precision', async () => {
    db.$queryRaw.mockResolvedValue([{ legacyProductId: 9007199254740993n, name: 'ERP product' }, { legacyProductId: 9007199254740994n }]);
    const result = await request(app).get('/api/admin/erp/products?limit=1').set('Authorization', admin);
    expect(result.status).toBe(200); expect(result.body.nextCursor).toBe('9007199254740993');
    expect(result.body.items[0].legacyProductId).toBe('9007199254740993');
  });
});

describe('session-based fusion workflows', () => {
  it('previews weighted taste/flavours/calories and does not save a recipe', async () => {
    db.product.findMany.mockResolvedValue([b, a]); // DB order must not affect input percentages.
    const result = await request(app).post('/api/me/creations/preview').send(recipe);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ totalGrams: 100, totalCalories: 425, caloriesPer100g: 425, percentages: [75, 25],
      profile: { sweet: 6.5, hot: 1, salt: 3, umami: 2, strength: 5, flavours: { caramel: 6.75, cheesy: 2 } }, differenceFromPreference: null });
    expect(db.fusion.create).not.toHaveBeenCalled();
  });
  it('rejects duplicate ingredients, multiple bases and spoofed ownership', async () => {
    for (const input of [{ ...recipe, userId: 'another-user' }, { ...recipe, items: [recipe.items[0], recipe.items[0]] },
      { ...recipe, items: recipe.items.map(item => ({ ...item, isBase: true })) }]) {
      expect((await request(app).post('/api/me/creations/preview').send(input)).status).toBe(400);
    }
    expect(db.product.findMany).not.toHaveBeenCalled();
  });
  it('rejects recipes with unpublished or foreign-store ingredients', async () => {
    db.product.findMany.mockResolvedValue([a]);
    expect((await request(app).post('/api/me/creations/preview').send(recipe)).status).toBe(404);
  });
  it('saves and updates recipes under session ownership and returns calculated results', async () => {
    db.product.findMany.mockResolvedValue([a, b]); db.fusion.create.mockResolvedValue({ id: 'fusion-a' });
    const saved = await request(app).post('/api/me/creations').send(recipe);
    expect(saved.status).toBe(201); expect(saved.body.calculation.totalCalories).toBe(425);
    expect(db.fusion.create.mock.calls[0][0].data).toMatchObject({ storefrontId: 'store-a', userId: 'customer-a' });
    db.fusion.findFirst.mockResolvedValue({ id: 'fusion-a' }); db.fusion.update.mockResolvedValue({ id: 'fusion-a', name: 'Changed mix' });
    const updated = await request(app).put('/api/me/creations/fusion-a').send({ ...recipe, name: 'Changed mix' });
    expect(updated.status).toBe(200); expect(updated.body.fusion.name).toBe('Changed mix');
    expect(updated.body.calculation.totalCalories).toBe(425);
  });
  it('deletes only owned recipes and removes children atomically', async () => {
    db.fusion.findFirst.mockResolvedValue(null);
    expect((await request(app).delete('/api/me/creations/other-recipe')).status).toBe(404);
    expect(db.fusionItem.deleteMany).not.toHaveBeenCalled();
    db.fusion.findFirst.mockResolvedValue({ id: 'mine' });
    expect((await request(app).delete('/api/me/creations/mine')).status).toBe(204);
    expect(db.fusion.findFirst.mock.calls.at(-1)![0].where).toEqual({ id: 'mine', storefrontId: 'store-a', userId: 'customer-a' });
    expect(db.fusionItem.deleteMany).toHaveBeenCalledWith({ where: { fusionId: 'mine', storefrontId: 'store-a' } });
    expect(db.fusion.delete).toHaveBeenCalledTimes(1);
  });
});

describe('ERP order administration', () => {
  it('requires admin auth and storefront scope before listing orders', async () => {
    expect((await request(app).get('/api/admin/orders?storefrontId=store-a')).status).toBe(401);
    expect((await request(app).get('/api/admin/orders').set('Authorization', admin)).status).toBe(400);
    db.order.findMany.mockResolvedValue([{ id: 'order-a', createdAt: new Date() }]);
    const response = await request(app).get('/api/admin/orders?storefrontId=store-a&userId=customer-a&status=PLACED&limit=1').set('Authorization', admin);
    expect(response.status).toBe(200);
    expect(db.order.findMany.mock.calls[0][0].where).toEqual({ storefrontId: 'store-a', userId: 'customer-a', status: 'PLACED' });
    expect(db.order.findMany.mock.calls[0][0].take).toBe(2);
  });
  it('serializes ERP order linkage IDs as strings and rejects missing orders', async () => {
    db.order.findFirst.mockResolvedValue({ id: 'order-a', erpLink: { legacyPreOrderId: 9007199254740993n, lines: [] }, items: [] });
    const response = await request(app).get('/api/admin/orders/order-a?storefrontId=store-a').set('Authorization', admin);
    expect(response.status).toBe(200); expect(response.body.erpLink.legacyPreOrderId).toBe('9007199254740993');
    db.order.findFirst.mockResolvedValue(null);
    expect((await request(app).get('/api/admin/orders/order-a?storefrontId=other-store').set('Authorization', admin)).status).toBe(404);
  });
});
