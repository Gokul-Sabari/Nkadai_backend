import { z } from 'zod';
import { fusionProfile, type ProductProfile } from './calculations.js';

const score = z.number().min(0).max(10);
const snapshot = z.object({
  sweet: score, hot: score, salt: score, umami: score, strength: score,
  caloriesPer100g: z.number().nonnegative(),
  flavours: z.array(z.object({ score, flavour: z.object({ name: z.string().min(1) }) })),
});

export function comboProfile(items: { quantity: number; gramsPerUnit: number; product: ProductProfile }[]) {
  if (items.length < 2 || items.some(item => !Number.isSafeInteger(item.quantity) || item.quantity <= 0)) {
    throw new Error('A combo requires at least two distinct products with positive integer quantities');
  }
  return fusionProfile(items.map(item => ({ product: item.product, grams: item.quantity * item.gramsPerUnit })));
}

export function purchasedReviewProfile(item: {
  comboId: string | null;
  listing: { product: ProductProfile } | null;
  components: { quantity: number; gramsPerUnit: number; profileJson: string }[];
}): ProductProfile {
  if (!item.comboId) {
    if (!item.listing) throw new Error('Purchased product listing is missing');
    return item.listing.product;
  }
  // A bundle review contributes ONCE, using its purchased composition, not the
  // current combo definition or a separate copy of the stars for each component.
  const result = comboProfile(item.components.map(component => ({
    quantity: component.quantity, gramsPerUnit: component.gramsPerUnit,
    product: snapshot.parse(JSON.parse(component.profileJson)),
  })));
  return {
    ...result.profile,
    caloriesPer100g: result.caloriesPer100g,
    flavours: Object.entries(result.profile.flavours).map(([name, value]) => ({ flavour: { name }, score: value })),
  };
}
