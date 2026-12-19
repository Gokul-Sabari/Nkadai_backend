import { z } from 'zod';

export const id = z.string().min(1).max(100);
export const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100);
export const price = z.string().regex(/^\d{1,16}(?:\.\d{1,2})?$/);
const score = z.number().min(0).max(10);
export const productInput = z.object({
  legacyProductId: z.string().regex(/^[1-9]\d{0,18}$/).refine(v => BigInt(v) <= 9223372036854775807n),
  slug, name: z.string().trim().min(1).max(200), sweet: score, hot: score, salt: score, umami: score, strength: score,
  description: z.string().trim().max(4000).nullable().optional(),
  caloriesPer100g: z.number().min(0).max(10000),
  flavours: z.array(z.object({ name: z.string().trim().min(1).max(200), score }).strict()).max(50).default([]),
}).strict().refine(v => new Set(v.flavours.map(f => f.name)).size === v.flavours.length, 'Duplicate flavours');
export const listingInput = z.object({ slug, isPublished: z.boolean().default(false), displayOrder: z.number().int().min(0).max(100000).default(0), priceOverride: price.nullable().optional() }).strict();
export const comboInput = z.object({ slug, name: z.string().trim().min(1).max(200), description: z.string().max(2000).nullable().optional(),
  imageUrl: z.url().max(1000).nullable().optional(), price, isPublished: z.boolean().default(false),
  items: z.array(z.object({ productId: id, quantity: z.number().int().min(1).max(100), gramsPerUnit: z.number().positive().max(100000),
    allocationWeight: z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/).refine(v => Number(v) > 0), displayOrder: z.number().int().min(0).max(100000).default(0),
  }).strict()).min(2).max(30),
}).strict().refine(v => new Set(v.items.map(i => i.productId)).size === v.items.length, 'Duplicate combo products');
export const storefrontInput = z.object({ slug, name: z.string().trim().min(1).max(200), isActive: z.boolean().default(false),
  legacyBrandIds: z.array(z.number().int().positive().max(2147483647)).max(100).default([]),
  legacyProductGroupIds: z.array(z.number().int().positive().max(2147483647)).max(100).default([]),
}).strict();

export const seedManifest = z.object({
  storefronts: z.array(storefrontInput).max(100).default([]),
  products: z.array(productInput).max(10000).default([]),
  listings: z.array(z.object({ storefrontSlug: slug, productSlug: slug, listing: listingInput }).strict()).max(10000).default([]),
  combos: z.array(z.object({ storefrontSlug: slug, combo: comboInput }).strict()).max(1000).default([]),
}).strict();
