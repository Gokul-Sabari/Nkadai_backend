import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db.js';
import { authenticate } from '../../auth.js';
import { loadCustomerProfile, productInclude } from '../profiles/service.js';
import { fusionProfile } from '../../calculations.js';
const id = z.string().min(1).max(100);
export const fusionRoutes = Router();
const fusionInput = z.object({
  storefrontId: id,
  userId: id,
  name: z.string().trim().min(1).max(200),
  items: z.array(z.object({ productId: id, grams: z.number().positive().max(100000), isBase: z.boolean() }).strict()).min(2).max(30),
}).strict().superRefine((value, ctx) => {
  if (value.items.filter(item => item.isBase).length !== 1) ctx.addIssue({ code: 'custom', message: 'Exactly one base product is required' });
  if (new Set(value.items.map(item => item.productId)).size !== value.items.length) ctx.addIssue({ code: 'custom', message: 'Duplicate products are not allowed' });
});

const recipeInput = z.object({ name: z.string().trim().min(1).max(200),
  items: z.array(z.object({ productId: id, grams: z.number().positive().max(100000), isBase: z.boolean() }).strict()).min(2).max(30),
}).strict().refine(v => v.items.filter(i => i.isBase).length === 1 && new Set(v.items.map(i => i.productId)).size === v.items.length,
  'Choose unique products and exactly one base');

for (const path of ['/fusions/preview', '/fusions']) {
  fusionRoutes.post(path, async (req, res) => {
    const input = fusionInput.parse(req.body);
    const db = getDb();
    const { storefrontId, userId } = input;
    const session = await authenticate(req, res);
    if (!session) return;
    if (session.userId !== userId || session.storefrontId !== storefrontId) { res.status(403).json({ error: 'Account scope mismatch' }); return; }
    const member = await db.storefrontCustomer.findFirst({ where: { storefrontId, userId, isActive: true, user: { isActive: true }, storefront: { isActive: true } } });
    if (!member) { res.status(404).json({ error: 'Customer not found in storefront' }); return; }
    const products = await db.product.findMany({ where: {
      id: { in: input.items.map(item => item.productId) },
      listings: { some: { storefrontId, isPublished: true } },
    }, include: productInclude });
    if (products.length !== input.items.length) { res.status(404).json({ error: 'Published product not found in storefront' }); return; }
    const preference = await loadCustomerProfile(storefrontId, userId);
    const calculation = fusionProfile(input.items.map(item => ({ grams: item.grams, product: products.find(product => product.id === item.productId)! })), preference.profile);
    if (path.endsWith('/preview')) { res.json(calculation); return; }
    const fusion = await db.fusion.create({ data: { storefrontId, userId, name: input.name,
      items: { create: input.items.map(item => ({ ...item, storefrontId })) },
    }, include: { items: true } });
    res.status(201).json({ fusion, calculation });
  });
}

fusionRoutes.get('/me/creations/:id', async (req, res) => {
  const fusionId = id.parse(req.params.id);
  const session = await authenticate(req, res);
  if (!session) return;
  const fusion = await getDb().fusion.findFirst({ where: { id: fusionId, storefrontId: session.storefrontId, userId: session.userId }, include: { items: true } });
  if (!fusion) { res.status(404).json({ error: 'Creation not found' }); return; }
  res.json(fusion);
});

fusionRoutes.post('/me/creations/preview', async (req, res) => {
  const input = recipeInput.parse(req.body);
  const session = await authenticate(req, res);
  if (!session) return;
  const products = await getDb().product.findMany({ where: { id: { in: input.items.map(item => item.productId) },
    listings: { some: { storefrontId: session.storefrontId, isPublished: true, storefront: { isActive: true } } },
  }, include: productInclude });
  if (products.length !== input.items.length) { res.status(404).json({ error: 'Published ingredient not found' }); return; }
  const preference = await loadCustomerProfile(session.storefrontId, session.userId);
  res.json(fusionProfile(input.items.map(item => ({ grams: item.grams, product: products.find(p => p.id === item.productId)! })), preference.profile));
});

for (const method of ['post', 'put'] as const) {
  fusionRoutes[method](method === 'post' ? '/me/creations' : '/me/creations/:id', async (req, res) => {
    const input = recipeInput.parse(req.body);
    const fusionId = method === 'put' ? id.parse((req.params as Record<string, string>).id) : undefined;
    const session = await authenticate(req, res);
    if (!session) return;
    if (fusionId && !await getDb().fusion.findFirst({ where: { id: fusionId, storefrontId: session.storefrontId, userId: session.userId } })) {
      res.status(404).json({ error: 'Creation not found' }); return;
    }
    const products = await getDb().product.findMany({ where: { id: { in: input.items.map(item => item.productId) }, listings: { some: { storefrontId: session.storefrontId, isPublished: true } } }, include: productInclude });
    if (products.length !== input.items.length) { res.status(404).json({ error: 'Published ingredient not found' }); return; }
    const preference = await loadCustomerProfile(session.storefrontId, session.userId);
    const fusion = await getDb().$transaction(async tx => {
      const scope = { storefrontId: session.storefrontId, userId: session.userId };
      if (fusionId) {
        const existing = await tx.fusion.findFirst({ where: { ...scope, id: fusionId } });
        if (!existing) return null;
        await tx.fusionItem.deleteMany({ where: { fusionId, storefrontId: scope.storefrontId } });
        return tx.fusion.update({ where: { id: fusionId }, data: { name: input.name,
          items: { create: input.items.map(item => ({ ...item, storefrontId: scope.storefrontId })) } }, include: { items: true } });
      }
      return tx.fusion.create({ data: { ...scope, name: input.name, items: { create: input.items.map(item => ({ ...item, storefrontId: scope.storefrontId })) } }, include: { items: true } });
    }, { isolationLevel: 'Serializable' });
    if (!fusion) { res.status(404).json({ error: 'Creation not found' }); return; }
    res.status(method === 'post' ? 201 : 200).json({ fusion,
      calculation: fusionProfile(input.items.map(item => ({ grams: item.grams, product: products.find(p => p.id === item.productId)! })), preference.profile) });
  });
}

fusionRoutes.delete('/me/creations/:id', async (req, res) => {
  const fusionId = id.parse(req.params.id);
  const session = await authenticate(req, res);
  if (!session) return;
  const deleted = await getDb().$transaction(async tx => {
    const where = { id: fusionId, storefrontId: session.storefrontId, userId: session.userId };
    if (!await tx.fusion.findFirst({ where })) return false;
    await tx.fusionItem.deleteMany({ where: { fusionId, storefrontId: session.storefrontId } });
    await tx.fusion.delete({ where: { id: fusionId } });
    return true;
  }, { isolationLevel: 'Serializable' });
  if (!deleted) { res.status(404).json({ error: 'Creation not found' }); return; }
  res.status(204).end();
});

