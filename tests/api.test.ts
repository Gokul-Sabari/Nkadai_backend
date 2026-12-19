import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app.js';

describe('documentation and validation without a database', () => {
  it('serves the OpenAPI spec and Swagger UI', async () => {
    const spec = await request(app).get('/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.paths['/api/fusions/preview']).toBeDefined();
    const docs = await request(app).get('/docs/');
    expect(docs.status).toBe(200);
    expect(docs.text).toContain('swagger-ui');
  });
  it('rejects invalid stars before querying a database', async () => {
    const res = await request(app).put('/api/order-items/example/review').send({ stars: 6 });
    expect(res.status).toBe(400);
  });
  it('rejects duplicates, multiple bases and nonpositive weights', async () => {
    for (const items of [
      [{ productId: 'a', grams: 10, isBase: true }, { productId: 'a', grams: 20, isBase: false }],
      [{ productId: 'a', grams: 10, isBase: true }, { productId: 'b', grams: 20, isBase: true }],
      [{ productId: 'a', grams: 0, isBase: true }, { productId: 'b', grams: 20, isBase: false }],
    ]) {
      const res = await request(app).post('/api/fusions/preview').send({ storefrontId: 'store-a', userId: 'demo-user', name: 'test', items });
      expect(res.status).toBe(400);
    }
  });
  it('returns 400 for malformed JSON', async () => {
    const res = await request(app).post('/api/fusions').set('Content-Type', 'application/json').send('{');
    expect(res.status).toBe(400);
  });
  it('validates catalogue limits and requires a storefront for legacy customer data', async () => {
    expect((await request(app).get('/api/products?limit=101')).status).toBe(400);
    expect((await request(app).get('/api/combos?limit=101')).status).toBe(400);
    expect((await request(app).get('/api/users/customer/profile')).status).toBe(400);
  });
});
