import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { getDb } from './db.js';
import { retryTransaction } from './platform/errors.js';
import { otpDeliveryConfig, sendOtp } from './otp-delivery.js';

export const auth = Router();
const minute = 60_000;
const day = 24 * 60 * minute;
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
// Codes are stored only as keyed digests. The key is the WhatsApp provider token,
// so rotating that token invalidates outstanding (five-minute) codes.
export function otpDigest(id: string, store: string, phone: string, code: string) {
  const delivery = otpDeliveryConfig();
  if (!delivery) throw new Error('WhatsApp delivery is not configured');
  return createHmac('sha256', delivery.token).update(JSON.stringify([id, store, phone, 'LOGIN', code])).digest('hex');
}

async function storeFor(req: Request) {
  if (process.env.CUSTOMER_AUTH_SCOPE === 'single') {
    const store = await getDb().storefront.upsert({
      where: { slug: 'customer-accounts' },
      create: { slug: 'customer-accounts', name: 'Customer accounts', isActive: true },
      update: {},
      select: { id: true, isActive: true },
    });
    return store.isActive ? { storefrontId: store.id } : null;
  }
  return getDb().storefrontDomain.findFirst({ where: {
    hostname: req.hostname.toLowerCase(), isActive: true, verifiedAt: { not: null }, storefront: { isActive: true },
  } });
}

// This API uses explicit bearer credentials, never ambient browser cookies.
// Browser clients should keep the token in memory and clear it on logout.
export async function authenticate(req: Request, res: Response) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.get('authorization') ?? '');
  if (!match) { res.status(401).json({ error: 'Login required' }); return null; }
  const domain = await storeFor(req);
  if (!domain) { res.status(401).json({ error: 'Login required' }); return null; }
  const now = new Date();
  const session = await getDb().customerSession.findFirst({ where: {
    tokenHash: tokenHash(match[1]), storefrontId: domain.storefrontId, revokedAt: null,
    expiresAt: { gt: now }, idleExpiresAt: { gt: now },
    membership: { isActive: true, user: { isActive: true }, storefront: { isActive: true } },
  } });
  if (!session) { res.status(401).json({ error: 'Login required' }); return null; }
  if (now.getTime() - session.lastSeenAt.getTime() > minute) {
    const updated = await getDb().customerSession.updateMany({ where: {
      id: session.id, revokedAt: null, expiresAt: { gt: now }, idleExpiresAt: { gt: now },
    }, data: { lastSeenAt: now, idleExpiresAt: new Date(Math.min(now.getTime() + 7 * day, session.expiresAt.getTime())) } });
    if (!updated.count) { res.status(401).json({ error: 'Login required' }); return null; }
  }
  return session;
}

auth.post('/otp/request', async (req, res) => {
  const { phone } = z.object({ phone: z.string().regex(/^\+[1-9]\d{7,14}$/) }).strict().parse(req.body);
  if (!otpDeliveryConfig()) {
    res.status(503).json({ error: 'WhatsApp delivery is not configured' }); return;
  }
  const domain = await storeFor(req);
  if (!domain) { res.status(404).json({ error: 'Storefront unavailable' }); return; }
  const now = new Date();
  const id = randomUUID();
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const digest = otpDigest(id, domain.storefrontId, phone, code);
  const ipHash = otpDigest('ip', domain.storefrontId, req.ip ?? '', 'rate-limit');
  // Serializable range reads make limits shared across API workers. A deadlock
  // aborts the request rather than bypassing the limit; clients can retry later.
  const challenge = await retryTransaction(() => getDb().$transaction(async tx => {
    const history = await tx.whatsappOtpChallenge.findMany({ where: {
      storefrontId: domain.storefrontId, createdAt: { gte: new Date(now.getTime() - 60 * minute) },
      OR: [{ phoneE164: phone }, { requestIpHash: ipHash }],
    } });
    const phoneHistory = history.filter(row => row.phoneE164 === phone);
    if (phoneHistory.length >= 5 || history.filter(row => row.requestIpHash === ipHash).length >= 20 ||
      phoneHistory.some(row => row.createdAt.getTime() > now.getTime() - minute)) return null;
    await tx.whatsappOtpChallenge.updateMany({ where: { storefrontId: domain.storefrontId, phoneE164: phone, purpose: 'LOGIN', consumedAt: null, invalidatedAt: null }, data: { invalidatedAt: now } });
    return tx.whatsappOtpChallenge.create({ data: {
      id, storefrontId: domain.storefrontId, phoneE164: phone, codeDigest: digest,
      expiresAt: new Date(now.getTime() + 5 * minute), requestIpHash: ipHash,
    } });
  }, { isolationLevel: 'Serializable' }));
  if (!challenge) { res.status(429).json({ error: 'Please try again later' }); return; }
  try {
    const providerMessageId = await sendOtp({ requestId: id, phone, code });
    await getDb().whatsappOtpChallenge.update({ where: { id }, data: { deliveryStatus: 'SENT', sentAt: new Date(), ...(providerMessageId ? { providerMessageId } : {}) } });
  } catch {
    await getDb().whatsappOtpChallenge.update({ where: { id }, data: { deliveryStatus: 'FAILED', invalidatedAt: new Date() } });
    res.status(503).json({ error: 'WhatsApp delivery unavailable' }); return;
  }
  res.status(202).json({ requestId: id, expiresAt: challenge.expiresAt, resendAfterSeconds: 60 });
});

auth.post('/otp/verify', async (req, res) => {
  const input = z.object({ requestId: z.string().uuid(), code: z.string().regex(/^\d{6}$/) }).strict().parse(req.body);
  const domain = await storeFor(req);
  if (!domain) { res.status(401).json({ error: 'Invalid or expired code' }); return; }
  const now = new Date();
  const token = randomBytes(32).toString('base64url');
  const result = await retryTransaction(() => getDb().$transaction(async tx => {
    const challenge = await tx.whatsappOtpChallenge.findFirst({ where: {
      id: input.requestId, storefrontId: domain.storefrontId, purpose: 'LOGIN', deliveryStatus: 'SENT',
      consumedAt: null, invalidatedAt: null, expiresAt: { gt: now },
    } });
    if (!challenge || challenge.attempts >= challenge.maxAttempts) return null;
    const correct = timingSafeEqual(Buffer.from(challenge.codeDigest, 'hex'), Buffer.from(otpDigest(challenge.id, challenge.storefrontId, challenge.phoneE164, input.code), 'hex'));
    const claimed = await tx.whatsappOtpChallenge.updateMany({ where: {
      id: challenge.id, attempts: challenge.attempts, consumedAt: null, invalidatedAt: null,
    }, data: { attempts: { increment: 1 }, ...(correct ? { consumedAt: now } : {}) } });
    if (!claimed.count || !correct) return null;
    const user = await tx.user.upsert({ where: { phoneE164: challenge.phoneE164 },
      create: { phoneE164: challenge.phoneE164, phoneVerifiedAt: now }, update: { phoneVerifiedAt: now } });
    if (!user.isActive) return null;
    const membership = await tx.storefrontCustomer.upsert({ where: { storefrontId_userId: { storefrontId: domain.storefrontId, userId: user.id } },
      create: { storefrontId: domain.storefrontId, userId: user.id }, update: {} });
    if (!membership.isActive) return null;
    await tx.customerSession.updateMany({ where: { storefrontId: domain.storefrontId, userId: user.id, revokedAt: null }, data: { revokedAt: now } });
    const session = await tx.customerSession.create({ data: {
      storefrontId: domain.storefrontId, userId: user.id, tokenHash: tokenHash(token),
      expiresAt: new Date(now.getTime() + 30 * day), idleExpiresAt: new Date(now.getTime() + 7 * day),
    } });
    return { user: { id: user.id, name: user.name, phoneE164: user.phoneE164 }, expiresAt: session.expiresAt };
  }, { isolationLevel: 'Serializable' }));
  res.set('Cache-Control', 'no-store');
  if (!result) { res.status(401).json({ error: 'Invalid or expired code' }); return; }
  res.json({ ...result, token, tokenType: 'Bearer' });
});

auth.post('/logout', async (req, res) => {
  const session = await authenticate(req, res);
  if (!session) return;
  await getDb().customerSession.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
  res.status(204).end();
});
