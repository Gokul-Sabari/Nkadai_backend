import { createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ shopifyOrderSync: { upsert: vi.fn(), update: vi.fn(),
  findFirst: vi.fn(), updateMany: vi.fn() } }));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
import { shopifyWebhooks, validHmac } from '../src/modules/shopify/webhooks.js';
import { processShopifyOrder } from '../src/modules/shopify/sync.js';

const secret = 'test-only-secret';
const shop = 'test-shop.myshopify.com';
const orderId = 'gid://shopify/Order/9007199254740993';
function signed(body: string) { return createHmac('sha256', secret).update(body).digest('base64'); }
const app = express();
app.use('/webhooks/shopify', shopifyWebhooks);
app.use(express.json());
app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  void _next; res.sendStatus(503);
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SHOPIFY_SHOP', shop); vi.stubEnv('SHOPIFY_CLIENT_ID', 'test-client');
  vi.stubEnv('SHOPIFY_CLIENT_SECRET', secret); vi.stubEnv('SHOPIFY_API_VERSION', '2026-10');
  vi.stubEnv('SHOPIFY_ERP_UPSERT_URL', 'https://erp.example/shopify/orders');
  vi.stubEnv('SHOPIFY_ERP_TOKEN', 'test-erp-token');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Shopify webhook ingress', () => {
  it('verifies exact raw bytes and rejects invalid signatures', () => {
    const raw = Buffer.from('{ "id": 1 }');
    expect(validHmac(raw, signed(raw.toString()), secret)).toBe(true);
    expect(validHmac(Buffer.from('{"id":1}'), signed(raw.toString()), secret)).toBe(false);
    expect(validHmac(raw, 'bad', secret)).toBe(false);
  });
  it('durably coalesces duplicate deliveries by exact Shopify GID', async () => {
    const body = JSON.stringify({ id: 9007199254740992, admin_graphql_api_id: orderId });
    for (let i = 0; i < 2; i++) {
      const res = await request(app).post('/webhooks/shopify/orders').set('Content-Type', 'application/json')
        .set('X-Shopify-Hmac-Sha256', signed(body)).set('X-Shopify-Shop-Domain', shop)
        .set('X-Shopify-Topic', 'orders/paid').send(body);
      expect(res.status).toBe(200);
    }
    expect(db.shopifyOrderSync.upsert).toHaveBeenCalledTimes(2);
    expect(db.shopifyOrderSync.upsert.mock.calls[0][0].where).toEqual({ shop_orderId: { shop, orderId } });
  });
  it('rejects forged signatures and other shops before any write', async () => {
    const body = JSON.stringify({ admin_graphql_api_id: orderId });
    for (const [domain, signature] of [[shop, 'bad'], ['other.myshopify.com', signed(body)]]) {
      const res = await request(app).post('/webhooks/shopify/orders').set('Content-Type', 'application/json')
        .set('X-Shopify-Hmac-Sha256', signature).set('X-Shopify-Shop-Domain', domain)
        .set('X-Shopify-Topic', 'orders/create').send(body);
      expect([400, 401]).toContain(res.status);
    }
    expect(db.shopifyOrderSync.upsert).not.toHaveBeenCalled();
  });
  it('returns failure when durable storage fails so Shopify retries', async () => {
    db.shopifyOrderSync.upsert.mockRejectedValue(new Error('offline'));
    const body = JSON.stringify({ admin_graphql_api_id: orderId });
    const res = await request(app).post('/webhooks/shopify/orders').set('Content-Type', 'application/json')
      .set('X-Shopify-Hmac-Sha256', signed(body)).set('X-Shopify-Shop-Domain', shop)
      .set('X-Shopify-Topic', 'orders/updated').send(body);
    expect(res.status).toBe(503);
  });
});

describe('Shopify ERP worker', () => {
  it('uses current Shopify data and fences completion by revision', async () => {
    db.shopifyOrderSync.findFirst.mockResolvedValue({ shop, orderId, revision: 2, attempts: 0 });
    db.shopifyOrderSync.updateMany.mockResolvedValue({ count: 1 });
    const updatedAt = '2026-12-17T10:00:00Z';
    const mockedFetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'test-token', expires_in: 86400 }))
      .mockResolvedValueOnce(Response.json({ data: { order: { id: orderId, updatedAt,
        lineItems: { nodes: [{ id: 'line-1' }], pageInfo: { hasNextPage: false, endCursor: null } } } } }))
      .mockResolvedValueOnce(Response.json({ orderId, persisted: true }));
    vi.stubGlobal('fetch', mockedFetch);
    expect(await processShopifyOrder()).toBe(true);
    const delivery = mockedFetch.mock.calls[2];
    expect(delivery[0]).toBe('https://erp.example/shopify/orders');
    expect(JSON.parse(delivery[1].body)).toMatchObject({ storefront: 'nkadai', orderId, sourceUpdatedAt: updatedAt });
    expect(delivery[1].headers['Idempotency-Key']).toContain('9007199254740993');
    expect(db.shopifyOrderSync.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ revision: 2 }), data: expect.objectContaining({ state: 'SYNCED' }),
    }));
  });
  it('does not send when another worker owns the order', async () => {
    db.shopifyOrderSync.findFirst.mockResolvedValue({ shop, orderId, revision: 2, attempts: 0 });
    db.shopifyOrderSync.updateMany.mockResolvedValue({ count: 0 });
    const mockedFetch = vi.fn(); vi.stubGlobal('fetch', mockedFetch);
    await processShopifyOrder();
    expect(mockedFetch).not.toHaveBeenCalled();
  });
});
