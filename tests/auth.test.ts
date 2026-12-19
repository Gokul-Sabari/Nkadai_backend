import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  storefront: { upsert: vi.fn() },
  storefrontDomain: { findFirst: vi.fn() },
  customerSession: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  whatsappOtpChallenge: { findFirst: vi.fn(), updateMany: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  user: { upsert: vi.fn() }, storefrontCustomer: { upsert: vi.fn() },
  review: { findMany: vi.fn() }, $transaction: vi.fn(),
}));
vi.mock('../src/db.js', () => ({ getDb: () => db }));
import { app } from '../src/app.js';
import { otpDigest, tokenHash } from '../src/auth.js';

const token = 'a'.repeat(43);
const requestId = '00000000-0000-4000-8000-000000000001';
beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('CUSTOMER_AUTH_SCOPE', 'domain');
  vi.stubEnv('WHATSAPP_OTP_PROVIDER', 'gateway');
  vi.unstubAllGlobals();
  vi.stubEnv('WHATSAPP_OTP_GATEWAY_URL', 'https://gateway.example/send');
  vi.stubEnv('WHATSAPP_OTP_GATEWAY_TOKEN', 'private-gateway-token');
  db.storefrontDomain.findFirst.mockResolvedValue({ storefrontId: 'store-a' });
  db.$transaction.mockImplementation(async fn => fn(db));
  db.customerSession.findFirst.mockResolvedValue({ id: 'session-a', userId: 'customer-a', storefrontId: 'store-a', lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 100000) });
});

describe('OTP and session boundaries', () => {
  it('requests an OTP in single-database mode without a hostname registration', async () => {
    vi.stubEnv('CUSTOMER_AUTH_SCOPE', 'single');
    db.storefront.upsert.mockResolvedValue({ id: 'accounts', isActive: true });
    db.whatsappOtpChallenge.findMany.mockResolvedValue([]);
    db.whatsappOtpChallenge.create.mockImplementation(async ({ data }) => data);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));
    const response = await request(app).post('/api/auth/otp/request').send({ phone: '+919876543210' });
    expect(response.status).toBe(202);
    expect(db.storefrontDomain.findFirst).not.toHaveBeenCalled();
    expect(db.whatsappOtpChallenge.create.mock.calls[0][0].data.storefrontId).toBe('accounts');
  });
  it('verifies OTP and authenticates sessions in the same single-database scope', async () => {
    vi.stubEnv('CUSTOMER_AUTH_SCOPE', 'single');
    db.storefront.upsert.mockResolvedValue({ id: 'accounts', isActive: true });
    db.whatsappOtpChallenge.findFirst.mockResolvedValue({ id: requestId, storefrontId: 'accounts', phoneE164: '+919876543210',
      codeDigest: otpDigest(requestId, 'accounts', '+919876543210', '123456'), attempts: 0, maxAttempts: 5 });
    db.whatsappOtpChallenge.updateMany.mockResolvedValue({ count: 1 });
    db.user.upsert.mockResolvedValue({ id: 'customer-a', isActive: true, phoneE164: '+919876543210' });
    db.storefrontCustomer.upsert.mockResolvedValue({ isActive: true });
    db.customerSession.create.mockResolvedValue({ expiresAt: new Date(Date.now() + 100000) });
    const response = await request(app).post('/api/auth/otp/verify').send({ requestId, code: '123456' });
    expect(response.status).toBe(200);
    expect(db.customerSession.create.mock.calls[0][0].data.storefrontId).toBe('accounts');
    db.review.findMany.mockResolvedValue([]);
    expect((await request(app).get('/api/me/profile').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    expect(db.customerSession.findFirst.mock.calls[0][0].where.storefrontId).toBe('accounts');
    expect(db.storefrontDomain.findFirst).not.toHaveBeenCalled();
  });
  it('rejects a disabled single-database account scope', async () => {
    vi.stubEnv('CUSTOMER_AUTH_SCOPE', 'single');
    db.storefront.upsert.mockResolvedValue({ id: 'accounts', isActive: false });
    expect((await request(app).post('/api/auth/otp/request').send({ phone: '+919876543210' })).status).toBe(404);
    expect(db.whatsappOtpChallenge.create).not.toHaveBeenCalled();
  });
  it('rejects anonymous requests to every private resource', async () => {
    for (const path of ['/api/me', '/api/me/profile', '/api/me/orders', '/api/me/creations', '/api/users/customer-a/profile?storefrontId=store-a']) {
      expect((await request(app).get(path)).status).toBe(401);
    }
    expect(db.review.findMany).not.toHaveBeenCalled();
  });
  it('prevents a valid session reading another customer or storefront', async () => {
    const response = await request(app).get('/api/users/customer-b/profile?storefrontId=store-a').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
    expect(db.review.findMany).not.toHaveBeenCalled();
    expect(db.customerSession.findFirst.mock.calls[0][0].where).toMatchObject({ tokenHash: tokenHash(token), storefrontId: 'store-a', revokedAt: null });
  });
  it('rejects expired, revoked or disabled sessions', async () => {
    db.customerSession.findFirst.mockResolvedValue(null);
    expect((await request(app).get('/api/me/profile').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });
  it('does not accept a session on an unverified host', async () => {
    db.storefrontDomain.findFirst.mockResolvedValue(null);
    expect((await request(app).get('/api/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect(db.customerSession.findFirst).not.toHaveBeenCalled();
  });
  it('revokes the actual session at logout', async () => {
    expect((await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`)).status).toBe(204);
    expect(db.customerSession.updateMany).toHaveBeenCalledWith({ where: { id: 'session-a', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });
  it('fails closed without WhatsApp delivery settings', async () => {
    vi.stubEnv('WHATSAPP_OTP_GATEWAY_URL', '');
    expect((await request(app).post('/api/auth/otp/request').send({ phone: '+919876543210' })).status).toBe(503);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('binds OTP digests to request, phone and store', () => {
    expect(otpDigest(requestId, 'a', '+919876543210', '123456')).not.toBe(otpDigest(requestId, 'b', '+919876543210', '123456'));
    expect(otpDigest(requestId, 'a', '+919876543210', '123456')).toHaveLength(64);
  });
  it('requests and verifies a code using only the Askeva settings', async () => {
    vi.stubEnv('WHATSAPP_OTP_PROVIDER', 'askeva');
    vi.stubEnv('WHATSAPP_OTP_GATEWAY_URL', '');
    vi.stubEnv('WHATSAPP_OTP_GATEWAY_TOKEN', '');
    vi.stubEnv('ASKEVA_API_ENDPOINT', 'https://backend.askeva.io/v1/message/send-message');
    vi.stubEnv('ASKEVA_TOKEN', 'fake-askeva-token');
    vi.stubEnv('ASKEVA_TEMPLATE_NAME', 'otp_verification');
    vi.stubEnv('ASKEVA_TEMPLATE_LANGUAGE', 'en');
    const send = vi.fn().mockResolvedValue(Response.json({ messages: [{ id: 'wamid.test' }] }));
    vi.stubGlobal('fetch', send);
    db.whatsappOtpChallenge.findMany.mockResolvedValue([]);
    db.whatsappOtpChallenge.create.mockImplementation(async ({ data }) => data);
    const requested = await request(app).post('/api/auth/otp/request').send({ phone: '+919876543210' });
    expect(requested.status).toBe(202);
    expect(send.mock.calls[0][0]).toBe('https://backend.askeva.io/v1/message/send-message?token=fake-askeva-token');
    const payload = JSON.parse(send.mock.calls[0][1].body);
    const code = payload.template.components[0].parameters[0].text;
    expect(code).toMatch(/^\d{6}$/);
    expect(payload).toEqual({ to: '919876543210', type: 'template', template: {
      language: { policy: 'deterministic', code: 'en' }, name: 'otp_verification', components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
      ],
    } });
    const stored = db.whatsappOtpChallenge.create.mock.calls[0][0].data;
    expect(JSON.stringify(stored)).not.toContain(`"${code}"`);
    db.whatsappOtpChallenge.findFirst.mockResolvedValue({ ...stored, attempts: 0, maxAttempts: 5 });
    db.whatsappOtpChallenge.updateMany.mockResolvedValue({ count: 1 });
    db.user.upsert.mockResolvedValue({ id: 'customer-a', isActive: true, phoneE164: '+919876543210' });
    db.storefrontCustomer.upsert.mockResolvedValue({ isActive: true });
    db.customerSession.create.mockResolvedValue({ expiresAt: new Date() });
    const verified = await request(app).post('/api/auth/otp/verify').send({ requestId: requested.body.requestId, code });
    expect(verified.status).toBe(200);
  });
  it('enforces the resend cooldown before contacting the gateway', async () => {
    vi.stubEnv('WHATSAPP_OTP_GATEWAY_URL', 'https://gateway.example/send');
    vi.stubEnv('WHATSAPP_OTP_GATEWAY_TOKEN', 'private-gateway-token');
    db.whatsappOtpChallenge.findMany.mockResolvedValue([{ phoneE164: '+919876543210', createdAt: new Date() }]);
    const response = await request(app).post('/api/auth/otp/request').send({ phone: '+919876543210' });
    expect(response.status).toBe(429);
    expect(db.whatsappOtpChallenge.create).not.toHaveBeenCalled();
    expect(db.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: 'Serializable' });
  });
  it('does not reset attempts after the verification budget is exhausted', async () => {
    db.whatsappOtpChallenge.findFirst.mockResolvedValue({ attempts: 5, maxAttempts: 5 });
    expect((await request(app).post('/api/auth/otp/verify').send({ requestId, code: '123456' })).status).toBe(401);
    expect(db.whatsappOtpChallenge.updateMany).not.toHaveBeenCalled();
  });
  it('commits a wrong-code attempt without creating a session', async () => {
    db.whatsappOtpChallenge.findFirst.mockResolvedValue({ id: requestId, storefrontId: 'store-a', phoneE164: '+919876543210', codeDigest: otpDigest(requestId, 'store-a', '+919876543210', '123456'), attempts: 0, maxAttempts: 5 });
    db.whatsappOtpChallenge.updateMany.mockResolvedValue({ count: 1 });
    const response = await request(app).post('/api/auth/otp/verify').send({ requestId, code: '111111' });
    expect(response.status).toBe(401);
    expect(db.whatsappOtpChallenge.updateMany.mock.calls[0][0].data).toEqual({ attempts: { increment: 1 } });
    expect(db.customerSession.create).not.toHaveBeenCalled();
  });
  it('issues only a hashed token after claiming the code once', async () => {
    db.whatsappOtpChallenge.findFirst.mockResolvedValue({ id: requestId, storefrontId: 'store-a', phoneE164: '+919876543210', codeDigest: otpDigest(requestId, 'store-a', '+919876543210', '123456'), attempts: 0, maxAttempts: 5 });
    db.whatsappOtpChallenge.updateMany.mockResolvedValue({ count: 1 });
    db.user.upsert.mockResolvedValue({ id: 'customer-a', isActive: true, phoneE164: '+919876543210' });
    db.storefrontCustomer.upsert.mockResolvedValue({ isActive: true });
    db.customerSession.create.mockResolvedValue({ expiresAt: new Date() });
    const response = await request(app).post('/api/auth/otp/verify').send({ requestId, code: '123456' });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(db.customerSession.create.mock.calls[0][0].data.tokenHash).toBe(tokenHash(response.body.token));
    db.whatsappOtpChallenge.updateMany.mockResolvedValue({ count: 0 });
    expect((await request(app).post('/api/auth/otp/verify').send({ requestId, code: '123456' })).status).toBe(401);
    expect(db.customerSession.create).toHaveBeenCalledTimes(1);
  });
});
