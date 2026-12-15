// Use decimal strings and integer minor units; floating point is unsuitable for
// distributing the customer's fixed combo price across ERP component rows.
function decimalUnits(value: string, scale: number) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match || (match[2]?.length ?? 0) > scale || match[1].length > 18 - scale) {
    throw new Error(`Expected a nonnegative DECIMAL(18,${scale}) string`);
  }
  return BigInt(match[1]) * 10n ** BigInt(scale) + BigInt((match[2] ?? '').padEnd(scale, '0'));
}

export function allocateComboPrice(price: string, components: { productId: string; allocationWeight: string }[]) {
  if (components.length < 2 || new Set(components.map(item => item.productId)).size !== components.length || components.some(item => !item.productId)) {
    throw new Error('A combo requires at least two distinct component products');
  }
  const total = decimalUnits(price, 2);
  const weights = components.map(item => decimalUnits(item.allocationWeight, 6));
  if (weights.some(weight => weight <= 0n)) throw new Error('Allocation weights must be positive');
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0n);
  const allocations = components.map((item, index) => ({
    productId: item.productId,
    amount: total * weights[index] / totalWeight,
    remainder: total * weights[index] % totalWeight,
  }));
  let leftover = total - allocations.reduce((sum, item) => sum + item.amount, 0n);
  const ranked = [...allocations].sort((a, b) => a.remainder === b.remainder
    ? (a.productId < b.productId ? -1 : 1) : (a.remainder > b.remainder ? -1 : 1));
  for (const item of ranked) {
    if (leftover === 0n) break;
    item.amount += 1n;
    leftover -= 1n;
  }
  return allocations.map(item => ({
    productId: item.productId,
    allocatedAmountPerCombo: `${item.amount / 100n}.${(item.amount % 100n).toString().padStart(2, '0')}`,
  }));
}
