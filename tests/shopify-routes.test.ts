import request from 'supertest';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ graphql: vi.fn(), db: { shopifyOrderSync: {
  groupBy: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(), update: vi.fn(),
} } }));
vi.mock('../src/modules/shopify/client.js', () => ({ graphql: mocks.graphql,
  shopifyConfig: () => ({ SHOPIFY_SHOP: 'test-shop.myshopify.com', SHOPIFY_CLIENT_SECRET: 'test-only-secret' }) }));
vi.mock('../src/db.js', () => ({ getDb: () => mocks.db }));
vi.mock('../src/platform/config.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/platform/config.js')>();
  return { config: { ...actual.config, ADMIN_API_TOKEN: 'test-administrator-token-at-least-32-characters' } };
});
import { app } from '../src/app.js';
import { children, resources } from '../src/modules/shopify/resources.js';
import { shopifyPaths } from '../src/modules/shopify/openapi.js';
import { AppError } from '../src/platform/errors.js';

const base = '/api/admin/shopify';
const authorization = 'Bearer test-administrator-token-at-least-32-characters';
const page = { nodes: [{ id: 'test' }], pageInfo: { hasNextPage: true, endCursor: 'next-cursor' } };
beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('Shopify administrator APIs and Swagger', () => {
  it('requires backend admin authentication for every documented operation before making network/database calls', async () => {
    for (const [path, operations] of Object.entries(shopifyPaths)) {
      for (const method of Object.keys(operations)) {
        const url = path.replace('{id}', '123');
        const response = method === 'post' ? await request(app).post(url).send({}) : await request(app).get(url);
        expect(response.status, `${method} ${url}`).toBe(401);
      }
    }
    expect(mocks.graphql).not.toHaveBeenCalled();
    expect(mocks.db.shopifyOrderSync.groupBy).not.toHaveBeenCalled();
  });
  it('serves every resource list with cursor pagination and bound GraphQL variables', async () => {
    for (const resource of resources) {
      mocks.graphql.mockResolvedValueOnce({ [resource.root]: page });
      const response = await request(app).get(`${base}/${resource.path}`).query({ first: 10, after: 'previous-cursor',
        ...(resource.search ? { query: 'title:"test"' } : {}) }).set('Authorization', authorization);
      expect(response.status, resource.path).toBe(200);
      expect(response.body).toEqual(page);
      const [query, variables] = mocks.graphql.mock.calls.at(-1)!;
      expect(variables).toMatchObject({ first: 10, after: 'previous-cursor' });
      expect(query).toContain('pageInfo');
      expect(query).not.toContain('title:"test"');
    }
  });
  it('supports exact numeric IDs above JavaScript safe integer limits on every detail route', async () => {
    for (const resource of resources) {
      const id = `gid://shopify/${resource.type}/9007199254740993`;
      mocks.graphql.mockResolvedValueOnce({ [resource.singular]: { id } });
      const response = await request(app).get(`${base}/${resource.path}/9007199254740993`).set('Authorization', authorization);
      expect(response.status, resource.path).toBe(200);
      expect(response.body.id).toBe(id);
      expect(mocks.graphql.mock.calls.at(-1)![1]).toEqual({ id });
    }
  });
  it('paginates every related detail connection without embedding truncated child lists', async () => {
    for (const child of children) {
      mocks.graphql.mockResolvedValueOnce({ [child.root]: { [child.field]: page } });
      const response = await request(app).get(`${base}/${child.parent}/123/${child.path}`)
        .query({ first: 5, after: 'cursor' }).set('Authorization', authorization);
      expect(response.status, `${child.parent}/${child.path}`).toBe(200);
      expect(response.body).toEqual(page);
      expect(mocks.graphql.mock.calls.at(-1)![1]).toEqual({ id: `gid://shopify/${child.type}/123`, first: 5, after: 'cursor' });
    }
  });
  it('rejects oversized pagination, mismatched GIDs and unknown query parameters before Shopify access', async () => {
    for (const url of ['/products?first=101', '/products?first=0', '/products?first=1.5', '/products?unexpected=true',
      '/products/not-a-shopify-id', '/products/gid%3A%2F%2Fshopify%2FCustomer%2F123', '/locations?query=name:test', '/products/123/images?query=test']) {
      const response = await request(app).get(`${base}${url}`).set('Authorization', authorization);
      expect(response.status, url).toBe(400);
    }
    expect(mocks.graphql).not.toHaveBeenCalled();
  });
  it('returns meaningful missing-resource and upstream access/authentication errors', async () => {
    mocks.graphql.mockResolvedValueOnce({ product: null });
    expect((await request(app).get(`${base}/products/123`).set('Authorization', authorization)).status).toBe(404);
    mocks.graphql.mockRejectedValueOnce(new AppError(403, 'SHOPIFY_ACCESS_DENIED', 'Missing scope'));
    expect((await request(app).get(`${base}/inventory-items`).set('Authorization', authorization)).status).toBe(403);
    mocks.graphql.mockRejectedValueOnce(new Error('SHOPIFY_TOKEN_HTTP_400'));
    const failure = await request(app).get(`${base}/products`).set('Authorization', authorization);
    expect(failure.status).toBe(502);
    expect(failure.body.code).toBe('SHOPIFY_TOKEN_HTTP_400');
  });
  it('scopes queue reads and retries to the configured shop and omits snapshot/lease secrets', async () => {
    mocks.db.shopifyOrderSync.groupBy.mockResolvedValue([]);
    await request(app).get(`${base}/sync/status`).set('Authorization', authorization);
    expect(mocks.db.shopifyOrderSync.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { shop: 'test-shop.myshopify.com' } }));
    mocks.db.shopifyOrderSync.findUnique.mockResolvedValue({ state: 'PENDING' });
    await request(app).get(`${base}/sync/orders/123`).set('Authorization', authorization);
    const selection = mocks.db.shopifyOrderSync.findUnique.mock.calls[0][0].select;
    expect(selection.snapshotJson).toBeUndefined(); expect(selection.leaseToken).toBeUndefined();
    mocks.db.shopifyOrderSync.updateMany.mockResolvedValue({ count: 2 });
    const retry = await request(app).post(`${base}/sync/retry-dead`).set('Authorization', authorization);
    expect(retry.status).toBe(202);
    expect(retry.body).toEqual({ requeued: 2 });
    expect(mocks.db.shopifyOrderSync.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { shop: 'test-shop.myshopify.com', state: 'DEAD' } }));
  });
  it('queues one backfill page and returns the next cursor instead of running an unbounded import', async () => {
    mocks.graphql.mockResolvedValueOnce({ currentAppInstallation: { accessScopes: [{ handle: 'read_all_orders' }, { handle: 'read_orders' }] } })
      .mockResolvedValueOnce({ orders: { nodes: [{ id: 'gid://shopify/Order/123' }], pageInfo: { hasNextPage: true, endCursor: 'next' } } });
    const response = await request(app).post(`${base}/sync/backfill`).set('Authorization', authorization).send({ first: 5 });
    expect(response.status).toBe(202); expect(response.body).toMatchObject({ queued: 1, hasNextPage: true, endCursor: 'next' });
    expect(mocks.db.shopifyOrderSync.upsert).toHaveBeenCalledTimes(1);
  });
  it('refuses historical backfill without historical order permission', async () => {
    mocks.graphql.mockResolvedValueOnce({ currentAppInstallation: { accessScopes: [{ handle: 'read_orders' }] } });
    const response = await request(app).post(`${base}/sync/backfill`).set('Authorization', authorization).send({ first: 5 });
    expect(response.status).toBe(403);
    expect(mocks.db.shopifyOrderSync.upsert).not.toHaveBeenCalled();
  });
  it('checks order access before queuing a manual sync', async () => {
    mocks.graphql.mockResolvedValueOnce({ order: null });
    expect((await request(app).post(`${base}/sync/orders/123`).set('Authorization', authorization)).status).toBe(404);
    expect(mocks.db.shopifyOrderSync.upsert).not.toHaveBeenCalled();
    mocks.graphql.mockResolvedValueOnce({ order: { id: 'gid://shopify/Order/123' } });
    expect((await request(app).post(`${base}/sync/orders/123`).set('Authorization', authorization)).status).toBe(202);
    expect(mocks.db.shopifyOrderSync.upsert).toHaveBeenCalledTimes(1);
  });
  it('reuses existing webhook subscriptions on repeated registration', async () => {
    const uri = 'https://example.com/webhooks/shopify/orders';
    vi.stubEnv('SHOPIFY_WEBHOOK_URL', uri);
    mocks.graphql.mockResolvedValueOnce({ webhookSubscriptions: { nodes: ['ORDERS_CREATE', 'ORDERS_UPDATED', 'ORDERS_CANCELLED', 'ORDERS_PAID']
      .map(topic => ({ topic, uri })), pageInfo: { hasNextPage: false, endCursor: null } } });
    const response = await request(app).post(`${base}/webhooks/register`).set('Authorization', authorization);
    expect(response.status).toBe(200); expect(response.body.subscriptions).toHaveLength(4);
    expect(response.body.subscriptions.every((item: { status: string }) => item.status === 'EXISTS')).toBe(true);
    expect(mocks.graphql).toHaveBeenCalledTimes(1);
  });
  it('publishes the actual Shopify resource paths and admin security scheme in Swagger', async () => {
    const response = await request(app).get('/openapi.json');
    for (const [path, operations] of Object.entries(shopifyPaths)) {
      for (const method of Object.keys(operations)) {
        expect(response.body.paths[path][method].security).toEqual([{ shopifyAdmin: [] }]);
      }
    }
    expect(response.body.components.securitySchemes.shopifyAdmin.type).toBe('http');
  });
});
