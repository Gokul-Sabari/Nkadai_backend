import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ $queryRaw: vi.fn(), $transaction: vi.fn(), deliveryReview: { upsert: vi.fn() } }));
const auth = vi.hoisted(() => ({ authenticate: vi.fn() }));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
vi.mock('../src/auth.js', async importOriginal => ({ ...await importOriginal<typeof import('../src/auth.js')>(), ...auth }));
import { app } from '../src/app.js';
import { readCustomerDeliveries } from '../src/modules/orders/customer-deliveries.js';
import { saveDeliveryReview } from '../src/modules/reviews/delivery-reviews.js';

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('REVIEW_DELIVERY_STATUS', '7');
  vi.stubEnv('REVIEW_ACTIVE_CANCEL_STATUS', '3');
  auth.authenticate.mockResolvedValue({ storefrontId: 'accounts', userId: 'customer-a' });
  db.$transaction.mockImplementation(async fn => fn(db));
});

it('lists delivery headers, purchased stock and existing customer reviews with pagination', async () => {
  const row = { id: '39522', createdAt: new Date('2026-12-18'), details: JSON.stringify({ Retailer_Id: 49130,
    Do_Inv_No: 'LSI/001061/26-27', retailerName: 'Test retailer', branchName: null, voucherTypeName: 'Sales',
    items: [{ id: '412366', productId: '689', productName: 'Test product', unitName: 'KG', brandName: null, review: { stars: 5 } }] }) };
  db.$queryRaw.mockResolvedValue([row, { ...row, id: '39521' }]);
  const response = await request(app).get('/api/me/deliveries?limit=1');
  expect(response.status).toBe(200);
  expect(response.body.items[0]).toMatchObject({ id: '39522', Retailer_Id: 49130, retailerName: 'Test retailer', branchName: null,
    items: [{ id: '412366', productId: '689', productName: 'Test product', unitName: 'KG', brandName: null, review: { stars: 5 } }] });
  expect(response.body.nextPage).toBe(2);
  expect(response.body.nextCursor).toBeTruthy();
  const sql = db.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain('s.Delivery_Order_Id = g.Do_Id');
  expect(sql.sql).toContain('r.Retailer_Id = g.Retailer_Id');
  expect(sql.sql).toContain('r.Whatsapp');
  expect(sql.sql).toContain('c.phoneVerifiedAt IS NOT NULL');
  expect(sql.sql).toContain('c.isActive = 1');
  expect(sql.values).toContain('customer-a');
});

it('uses the delivery cursor without skipping another page', async () => {
  db.$queryRaw.mockResolvedValue([]);
  await readCustomerDeliveries('accounts', 'customer-a', { page: 1, limit: 20, cursor: { id: '39522', createdAt: '2026-12-18T00:00:00.000Z' } });
  const sql = db.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain('g.Do_Id <');
  expect(sql.values).toContain(39522n);
  expect(sql.values.slice(-2)).toEqual([0, 21]);
});

it('returns no matching deliveries and hides unknown or other customers delivery details', async () => {
  db.$queryRaw.mockResolvedValue([]);
  expect((await request(app).get('/api/me/deliveries')).body).toEqual({ items: [], nextPage: null, nextCursor: null });
  expect((await request(app).get('/api/me/deliveries/39522')).status).toBe(404);
});

it('rejects anonymous delivery history and reviews before querying purchases', async () => {
  auth.authenticate.mockImplementation(async (_req, res) => { res.status(401).json({ error: 'Login required' }); return null; });
  expect((await request(app).get('/api/me/deliveries')).status).toBe(401);
  expect((await request(app).post('/api/me/delivery-items/412366/review').send({ stars: 5 })).status).toBe(401);
  expect(db.$queryRaw).not.toHaveBeenCalled();
  expect(db.deliveryReview.upsert).not.toHaveBeenCalled();
});

it('records or updates one review per customer purchase, deriving product and invoice from ERP', async () => {
  const purchase = { deliveryId: 39170n, deliveryStockId: 412366n, legacyProductId: 689 };
  db.$queryRaw.mockResolvedValue([{ ...purchase, canReview: true, reviewEligibilityReason: null }]);
  db.deliveryReview.upsert.mockResolvedValue({ id: 'review-a', ...purchase, stars: 5 });
  const response = await request(app).post('/api/me/delivery-items/412366/review').send({ stars: 5, comment: 'Good product' });
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ deliveryId: '39170', deliveryStockId: '412366', legacyProductId: 689 });
  expect(db.deliveryReview.upsert).toHaveBeenCalledWith(expect.objectContaining({
    where: { storefrontId_userId_deliveryStockId: { storefrontId: 'accounts', userId: 'customer-a', deliveryStockId: 412366n } },
    create: { storefrontId: 'accounts', userId: 'customer-a', ...purchase, stars: 5, comment: 'Good product' },
  }));
  const sql = db.$queryRaw.mock.calls[0][0];
  expect(sql.sql).toContain('s.Bill_Qty > 0');
  expect(sql.sql).toContain('g.Cancel_status =');
  expect(sql.sql).toContain('g.Delivery_Status =');
  expect(sql.sql).toContain('r.Whatsapp');
  expect(sql.values).toContain(7);
  expect(sql.values).toContain('3');
  expect(sql.values).toContain('customer-a');
  expect(db.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: 'Serializable' });
});

it('rejects missing or ambiguous purchases without creating a review', async () => {
  for (const rows of [[], [{}, {}]]) {
    db.$queryRaw.mockResolvedValue(rows);
    await expect(saveDeliveryReview('accounts', 'customer-a', '412366', { stars: 5 })).rejects.toMatchObject({ status: 404 });
  }
  expect(db.deliveryReview.upsert).not.toHaveBeenCalled();
});

it('explains a pending delivery with 409 and does not write a review', async () => {
  db.$queryRaw.mockResolvedValue([{ deliveryId: 543217n, deliveryStockId: 3693873n, legacyProductId: 293,
    canReview: false, reviewEligibilityReason: 'PURCHASE_NOT_DELIVERED' }]);
  const response = await request(app).post('/api/me/delivery-items/3693873/review').send({ stars: 5 });
  expect(response.status).toBe(409);
  expect(response.body).toMatchObject({ code: 'PURCHASE_NOT_DELIVERED',
    error: 'This purchase has not been marked delivered. Reviews are allowed after delivery.' });
  expect(db.deliveryReview.upsert).not.toHaveBeenCalled();
});

it('rejects uncompleted purchases and invalid billed items with an eligibility explanation', async () => {
  for (const reason of ['PURCHASE_NOT_COMPLETED', 'PURCHASE_ITEM_INVALID']) {
    db.$queryRaw.mockResolvedValue([{ deliveryId: 543217n, deliveryStockId: 3693873n, legacyProductId: 293,
      canReview: false, reviewEligibilityReason: reason }]);
    const response = await request(app).put('/api/me/delivery-items/3693873/review').send({ stars: 5 });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe(reason);
  }
  expect(db.deliveryReview.upsert).not.toHaveBeenCalled();
});

it('rejects product and account spoofing and invalid ratings or stock IDs', async () => {
  for (const body of [{ stars: 0 }, { stars: 6 }, { stars: 2.5 }, { stars: 5, productId: 689 }, { stars: 5, userId: 'customer-b' }]) {
    expect((await request(app).post('/api/me/delivery-items/412366/review').send(body)).status).toBe(400);
  }
  expect((await request(app).post('/api/me/delivery-items/9223372036854775808/review').send({ stars: 5 })).status).toBe(400);
  expect(db.$queryRaw).not.toHaveBeenCalled();
});

it('keeps review writes disabled until ERP status meanings are configured', async () => {
  vi.stubEnv('REVIEW_DELIVERY_STATUS', '');
  expect((await request(app).put('/api/me/delivery-items/412366/review').send({ stars: 5 })).status).toBe(503);
  expect(db.$transaction).not.toHaveBeenCalled();
});
