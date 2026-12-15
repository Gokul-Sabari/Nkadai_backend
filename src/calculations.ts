export const dimensions = ['sweet', 'hot', 'salt', 'umami', 'strength'] as const;
export type Profile = Record<typeof dimensions[number], number>;
export type ProductProfile = Profile & {
  caloriesPer100g: number;
  flavours: { score: number; flavour: { name: string } }[];
};

function average(entries: { product: ProductProfile; weight: number }[]) {
  const total = entries.reduce((sum, item) => sum + item.weight, 0);
  const profile = Object.fromEntries(dimensions.map(key => [key,
    entries.reduce((sum, item) => sum + item.product[key] * item.weight, 0) / total,
  ])) as Profile;
  const flavours: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const { product, weight } of entries) {
    for (const { flavour, score } of product.flavours) {
      flavours[flavour.name] = (flavours[flavour.name] ?? 0) + score * weight / total;
    }
  }
  return { ...profile, flavours };
}

export function customerProfile(reviews: { stars: number; product: ProductProfile }[]) {
  if (!reviews.length) return { reviewCount: 0, totalStars: 0, profile: null };
  return {
    reviewCount: reviews.length,
    totalStars: reviews.reduce((sum, review) => sum + review.stars, 0),
    profile: average(reviews.map(review => ({ ...review, weight: review.stars }))),
  };
}

export function fusionProfile(items: { grams: number; product: ProductProfile }[], preference?: Profile | null) {
  if (!items.length || items.some(item => !Number.isFinite(item.grams) || item.grams <= 0)) {
    throw new Error('Fusion items must have positive, finite grams');
  }
  const totalGrams = items.reduce((sum, item) => sum + item.grams, 0);
  const profile = average(items.map(item => ({ ...item, weight: item.grams })));
  const totalCalories = items.reduce((sum, item) => sum + item.product.caloriesPer100g * item.grams / 100, 0);
  return {
    totalGrams, profile, totalCalories, caloriesPer100g: totalCalories / totalGrams * 100,
    percentages: items.map(item => item.grams / totalGrams * 100),
    differenceFromPreference: preference
      ? Object.fromEntries(dimensions.map(key => [key, profile[key] - preference[key]])) : null,
  };
}
