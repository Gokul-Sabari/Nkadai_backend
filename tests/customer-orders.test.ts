import { beforeEach, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({ user: { findUnique: vi.fn() }, $queryRaw: vi.fn() }));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
import { listCustomerOrders } from '../src/modules/orders/customer-orders.js';
beforeEach(() => vi.resetAllMocks());
it('returns no orders without a verified customer phone', async () => {
  db.user.findUnique.mockResolvedValue({ phoneE164: '+919876543210', phoneVerifiedAt: null });
  expect(await listCustomerOrders('customer-a', { page: 1, limit: 20, cursor: undefined })).toEqual({ items: [], nextPage: null, nextCursor: null });
  expect(db.$queryRaw).not.toHaveBeenCalled();
});
it('uses only the authenticated phone and returns ERP headers with stock details and pagination', async () => {
  db.user.findUnique.mockResolvedValue({ phoneE164: '+919876543210', phoneVerifiedAt: new Date() });
  const row = { id: '12', createdAt: new Date('2026-01-01'), details: JSON.stringify({ So_Id: 12, items: [{ Item_Id: 8, Bill_Qty: 2 }] }) };
  db.$queryRaw.mockResolvedValue([row, { ...row, id: '11' }]);
  const result = await listCustomerOrders('customer-a', { page: 1, limit: 1, cursor: undefined });
  expect(db.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'customer-a' } }));
  const [sql, ...parameters] = db.$queryRaw.mock.calls[0];
  expect(sql.join(' ')).toContain('r.Retailer_Id = g.Retailer_Id');
  expect(sql.join(' ')).toContain('s.Sales_Order_Id = g.So_Id');
  expect(parameters.some(value => value?.sql?.includes('r.Whatsapp'))).toBe(true);
  const phoneMatch = parameters.find(value => value?.sql?.includes("LEFT("));
  expect(phoneMatch.values).toContain('+919876543210');
  expect(phoneMatch.sql).toContain("= '+91'");
  expect(result.items[0].items).toEqual([{ Item_Id: 8, Bill_Qty: 2 }]);
  expect(result.nextPage).toBe(2);
  expect(result.nextCursor).toBeTruthy();
});
it('returns an empty page when no retailer orders match', async () => {
  db.user.findUnique.mockResolvedValue({ phoneE164: '+919876543210', phoneVerifiedAt: new Date() });
  db.$queryRaw.mockResolvedValue([]);
  expect(await listCustomerOrders('customer-a', { page: 1, limit: 20, cursor: undefined })).toEqual({ items: [], nextPage: null, nextCursor: null });
});

