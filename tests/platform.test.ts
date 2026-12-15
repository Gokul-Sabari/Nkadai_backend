import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { BoundedCache } from '../src/platform/cache.js';
import { bulkhead } from '../src/platform/http.js';
import { retryTransaction } from '../src/platform/errors.js';
import { nextCursor, pageQuery } from '../src/platform/pagination.js';
import { cents, money } from '../src/modules/orders/contracts.js';

describe('bounded infrastructure', () => {
  it('coalesces a hot-key burst into one load and expires correctly', async () => {
    let now = 0;
    const cache = new BoundedCache(2, () => now);
    const load = vi.fn(async () => ({ result: 1 }));
    const values = await Promise.all(Array.from({ length: 1000 }, () => cache.get('hot', 100, load)));
    expect(load).toHaveBeenCalledTimes(1);
    expect(values).toHaveLength(1000);
    now = 101;
    await cache.get('hot', 100, load);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('bounds cache entries and never caches failures or oversized payloads', async () => {
    const cache = new BoundedCache(1);
    const load = vi.fn(async () => 1);
    await cache.get('a', 1000, load); await cache.get('b', 1000, load); await cache.get('a', 1000, load);
    expect(load).toHaveBeenCalledTimes(3);
    const fail = vi.fn(async () => { throw new Error('offline'); });
    await expect(cache.get('f', 1000, fail)).rejects.toThrow('offline');
    await expect(cache.get('f', 1000, fail)).rejects.toThrow('offline');
    expect(fail).toHaveBeenCalledTimes(2);
    const large = vi.fn(async () => 'a'.repeat(600000));
    await cache.get('large', 1000, large); await cache.get('large', 1000, large);
    expect(large).toHaveBeenCalledTimes(2);
  });
  it('does not repopulate an invalidated cache from an older in-flight read', async () => {
    const cache = new BoundedCache();
    let release: (v: string) => void = () => {};
    const old = cache.get('key', 1000, () => new Promise<string>(resolve => { release = resolve; }));
    cache.clear();
    expect(await cache.get('key', 1000, async () => 'new')).toBe('new');
    release('old');
    await old;
    expect(await cache.get('key', 1000, async () => 'wrong')).toBe('new');
  });
  it('rejects excess requests immediately and accepts traffic after capacity returns', async () => {
    const app = express();
    let release: () => void = () => {};
    let entered: () => void = () => {};
    const ready = new Promise<void>(resolve => { entered = resolve; });
    app.use(bulkhead(1));
    app.get('/', async (_req, res) => { entered(); await new Promise<void>(resolve => { release = resolve; }); res.json({ ok: true }); });
    const pending = request(app).get('/').then(r => r);
    await ready;
    const overloaded = await request(app).get('/');
    expect(overloaded.status).toBe(503);
    expect(overloaded.headers['retry-after']).toBe('1');
    release();
    expect((await pending).status).toBe(200);
  });
  it('retries only rolled-back serialization conflicts', async () => {
    const transaction = vi.fn().mockRejectedValueOnce({ code: 'P2034' }).mockResolvedValue('ok');
    expect(await retryTransaction(transaction)).toBe('ok');
    expect(transaction).toHaveBeenCalledTimes(2);
    const ambiguous = vi.fn().mockRejectedValue({ code: 'P1001' });
    await expect(retryTransaction(ambiguous)).rejects.toMatchObject({ code: 'P1001' });
    expect(ambiguous).toHaveBeenCalledTimes(1);
  });
  it('round-trips seek cursors and rejects malformed or excessive pagination', () => {
    const row = { id: 'order-a', createdAt: new Date('2026-12-15T00:00:00Z') };
    expect(pageQuery.parse({ cursor: nextCursor(row) }).cursor).toEqual({ id: row.id, createdAt: row.createdAt.toISOString() });
    expect(pageQuery.safeParse({ cursor: 'invalid' }).success).toBe(false);
    expect(pageQuery.safeParse({ limit: 101 }).success).toBe(false);
    expect(pageQuery.safeParse({ page: 101 }).success).toBe(false);
  });
  it('keeps checkout totals in exact integer minor units', () => {
    expect(money(cents('0.10') + cents('0.20'))).toBe('0.30');
    expect(() => cents('1.005')).toThrow();
    expect(() => money(cents('9999999999999999.99') * 2n)).toThrow();
  });
});
