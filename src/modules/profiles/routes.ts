import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../auth.js';
import { getDb } from '../../db.js';
import { AppError } from '../../platform/errors.js';
import { loadCustomerProfile } from './service.js';

export const profileRoutes = Router();
const brandId = z.coerce.number().int().positive().max(2147483647);
const score = z.number().min(0).max(10).nullable().optional();
const preference = z.object({ sweet: score, hot: score, salt: score, umami: score, strength: score, healthNotes: z.string().max(2000).nullable().optional() }).strict();

profileRoutes.patch('/me', async (req, res) => {
  const input = z.object({ name: z.string().trim().min(1).max(200) }).strict().parse(req.body);
  const session = await authenticate(req, res);
  if (!session) return;
  res.json(await getDb().user.update({ where: { id: session.userId }, data: input, select: { id: true, name: true, phoneE164: true } }));
});

for (const method of ['get', 'patch'] as const) {
  profileRoutes[method]('/me/profiles/:brandId', async (req, res) => {
    const legacyBrandId = brandId.parse(req.params.brandId);
    const input = method === 'patch' ? preference.parse(req.body) : undefined;
    const session = await authenticate(req, res);
    if (!session) return;
    const brand = await getDb().storefrontBrand.findUnique({ where: { storefrontId_legacyBrandId: { storefrontId: session.storefrontId, legacyBrandId } } });
    if (!brand) throw new AppError(404, 'BRAND_NOT_FOUND', 'Brand is not configured for this storefront');
    const key = { storefrontId: session.storefrontId, userId: session.userId, legacyBrandId };
    const saved = input
      ? await getDb().customerPreference.upsert({ where: { storefrontId_userId_legacyBrandId: key }, create: { ...key, ...input }, update: input })
      : await getDb().customerPreference.findUnique({ where: { storefrontId_userId_legacyBrandId: key } });
    res.json({ preferences: saved, calculated: await loadCustomerProfile(session.storefrontId, session.userId, legacyBrandId),
      mixedBrandComboPolicy: 'Only bundles whose components all belong to this brand contribute to this brand profile' });
  });
}
