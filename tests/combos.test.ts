import { describe, expect, it } from 'vitest';
import { comboProfile, purchasedReviewProfile } from '../src/combos.js';
import { customerProfile } from '../src/calculations.js';

const popcorn = { sweet: 3, hot: 2, salt: 3, umami: 7, strength: 6.6, caloriesPer100g: 380, flavours: [{ flavour: { name: 'nutty' }, score: 6.6 }] };
const caramel = { sweet: 4, hot: 0, salt: 1, umami: 3, strength: 3.3, caloriesPer100g: 450, flavours: [{ flavour: { name: 'caramel' }, score: 3.3 }] };
const components = [
  { quantity: 2, gramsPerUnit: 50, profileJson: JSON.stringify(popcorn) },
  { quantity: 1, gramsPerUnit: 100, profileJson: JSON.stringify(caramel) },
];

describe('combos as a single purchased item', () => {
  it('multiplies component quantity by grams per unit for nutrition', () => {
    const result = comboProfile([
      { quantity: 2, gramsPerUnit: 50, product: popcorn },
      { quantity: 1, gramsPerUnit: 100, product: caramel },
    ]);
    expect(result.totalGrams).toBe(200);
    expect(result.profile.sweet).toBeCloseTo(3.5);
    expect(result.caloriesPer100g).toBeCloseTo(415);
    expect(result.totalCalories).toBeCloseTo(830);
    expect(result.percentages).toEqual([50, 50]);
  });

  it('counts the whole-combo rating once using purchased snapshots', () => {
    const profile = purchasedReviewProfile({ comboId: 'combo-a', listing: null, components });
    const result = customerProfile([{ stars: 5, product: popcorn }, { stars: 1, product: profile }]);
    expect(result.reviewCount).toBe(2);
    expect(result.totalStars).toBe(6);
    expect(result.profile?.sweet).toBeCloseTo((3 * 5 + 3.5) / 6);
    expect(profile.flavours).toContainEqual({ flavour: { name: 'nutty' }, score: 3.3 });
  });

  it('does not use a current product listing instead of purchased combo contents', () => {
    const changed = { ...popcorn, sweet: 10 };
    expect(purchasedReviewProfile({ comboId: 'combo-a', listing: { product: changed }, components }).sweet).toBeCloseTo(3.5);
    expect(purchasedReviewProfile({ comboId: null, listing: { product: changed }, components: [] }).sweet).toBe(10);
  });

  it('rejects incomplete combos and corrupted purchase snapshots', () => {
    expect(() => comboProfile([{ quantity: 1, gramsPerUnit: 50, product: popcorn }])).toThrow();
    expect(() => comboProfile([{ quantity: 0, gramsPerUnit: 50, product: popcorn }, { quantity: 1, gramsPerUnit: 50, product: caramel }])).toThrow();
    expect(() => purchasedReviewProfile({ comboId: 'combo-a', listing: null, components: [] })).toThrow();
    expect(() => purchasedReviewProfile({ comboId: 'combo-a', listing: null, components: [components[0], { ...components[1], profileJson: '{}' }] })).toThrow();
  });
});
