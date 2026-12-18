import { describe, expect, it } from 'vitest';
import { customerProfile, fusionProfile } from '../src/calculations.js';

const products = [
  { sweet: 3, hot: 2, salt: 3, umami: 7, strength: 6.6, caloriesPer100g: 380, flavours: [{ flavour: { name: 'nutty' }, score: 6.6 }] },
  { sweet: 4, hot: 0, salt: 1, umami: 3, strength: 3.3, caloriesPer100g: 450, flavours: [] },
  { sweet: 1, hot: 8, salt: 5, umami: 5, strength: 9.9, caloriesPer100g: 480, flavours: [] },
  { sweet: 2, hot: 5, salt: 4, umami: 2, strength: 6.6, caloriesPer100g: 420, flavours: [] },
];
describe('review weighting', () => {
  it('uses each review star weight with consistent source data', () => {
    const result = customerProfile(products.map((product, index) => ({ product, stars: [5, 5, 2, 3][index] })));
    expect(result.totalStars).toBe(15);
    expect(result.profile?.sweet).toBeCloseTo(43 / 15);
    expect(result.profile?.hot).toBeCloseTo(41 / 15);
    expect(result.profile?.salt).toBeCloseTo(42 / 15);
    expect(result.profile?.umami).toBeCloseTo(66 / 15);
    expect(result.profile?.strength).toBeCloseTo(89.1 / 15);
    expect(result.profile?.flavours.nutty).toBeCloseTo(33 / 15);
  });
  it('returns no invented preference for unrated customers', () => {
    expect(customerProfile([]).profile).toBeNull();
  });
});
describe('fusion weighting', () => {
  it('distinguishes serving calories from calories per 100g', () => {
    const result = fusionProfile(products.slice(0, 3).map((product, index) => ({ product, grams: [50, 20, 10][index] })));
    expect(result.percentages).toEqual([62.5, 25, 12.5]);
    expect(result.profile.sweet).toBeCloseTo(3);
    expect(result.profile.hot).toBeCloseTo(2.25);
    expect(result.profile.salt).toBeCloseTo(2.75);
    expect(result.profile.umami).toBeCloseTo(5.75);
    expect(result.profile.strength).toBeCloseTo(6.1875);
    expect(result.caloriesPer100g).toBeCloseTo(410);
    expect(result.totalCalories).toBeCloseTo(328);
  });
  it('rejects empty or invalid weights', () => {
    expect(() => fusionProfile([])).toThrow();
    expect(() => fusionProfile([{ product: products[0], grams: 0 }])).toThrow();
  });
});
