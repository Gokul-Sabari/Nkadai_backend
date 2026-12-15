import { readFile } from 'node:fs/promises';
import { getDb, disconnectDb } from '../src/db.js';
import { seedManifest } from '../src/modules/catalog/contracts.js';
import { upsertCombo, upsertProduct, upsertStorefront } from '../src/modules/catalog/admin-service.js';

const manifest = process.env.SEED_MANIFEST ? seedManifest.parse(JSON.parse(await readFile(process.env.SEED_MANIFEST, 'utf8'))) : undefined;
try {
  const db = getDb();
  for (const name of ['caramel', 'cheesy', 'nutty', 'spicy']) {
    await db.flavour.upsert({ where: { name }, create: { name }, update: {} });
  }
  // Reference storefronts start disabled. Reruns preserve configured stores.
  for (const [slug, name] of [['nkadai', 'Nkadai'], ['mobite', 'Mobite'], ['cerelia', 'Cerelia']]) {
    await db.storefront.upsert({ where: { slug }, create: { slug, name, isActive: false }, update: {} });
  }
  if (manifest) {
    for (const store of manifest.storefronts) await upsertStorefront(store);
    for (const product of manifest.products) await upsertProduct(product);
    for (const item of manifest.listings) {
      const store = await db.storefront.findUniqueOrThrow({ where: { slug: item.storefrontSlug } });
      const product = await db.product.findUniqueOrThrow({ where: { slug: item.productSlug } });
      await db.storefrontProduct.upsert({ where: { storefrontId_productId: { storefrontId: store.id, productId: product.id } },
        create: { ...item.listing, storefrontId: store.id, productId: product.id }, update: item.listing });
    }
    for (const item of manifest.combos) {
      const store = await db.storefront.findUniqueOrThrow({ where: { slug: item.storefrontSlug } });
      await upsertCombo(store.id, item.combo);
    }
  }
  console.log(JSON.stringify({ seeded: 'reference-data-and-optional-curated-manifest', storefronts: 3, flavours: 4, manifestApplied: Boolean(manifest) }));
} finally { await disconnectDb(); }
