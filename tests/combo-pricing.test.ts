import { describe, expect, it } from 'vitest';
import { allocateComboPrice } from '../src/combo-pricing.js';

describe('one fixed website combo price', () => {
  it('allocates 299 exactly without adding the individual product prices', () => {
    expect(allocateComboPrice('299.00', [
      { productId: 'popcorn', allocationWeight: '200' },
      { productId: 'caramel', allocationWeight: '100' },
    ])).toEqual([
      { productId: 'popcorn', allocatedAmountPerCombo: '199.33' },
      { productId: 'caramel', allocatedAmountPerCombo: '99.67' },
    ]);
  });
  it('distributes a remainder deterministically by product ID', () => {
    const components = ['c', 'b', 'a'].map(productId => ({ productId, allocationWeight: '1' }));
    const result = allocateComboPrice('0.01', components);
    expect(result.find(item => item.productId === 'a')?.allocatedAmountPerCombo).toBe('0.01');
    expect(result.filter(item => item.allocatedAmountPerCombo === '0.00')).toHaveLength(2);
  });
  it('supports free bundles and full SQL decimal precision', () => {
    const components = ['a', 'b'].map(productId => ({ productId, allocationWeight: '1.000000' }));
    expect(allocateComboPrice('0.00', components).every(item => item.allocatedAmountPerCombo === '0.00')).toBe(true);
    expect(allocateComboPrice('9999999999999999.99', components)[0].allocatedAmountPerCombo).toBe('5000000000000000.00');
  });
  it('rejects negative/overprecision prices, invalid weights and duplicate products', () => {
    const components = ['a', 'b'].map(productId => ({ productId, allocationWeight: '1' }));
    expect(() => allocateComboPrice('-1', components)).toThrow();
    expect(() => allocateComboPrice('1.001', components)).toThrow();
    expect(() => allocateComboPrice('1.00', components.map(item => ({ ...item, allocationWeight: '0' })))).toThrow();
    expect(() => allocateComboPrice('1.00', [components[0], components[0]])).toThrow();
  });
});
