import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../../platform/errors.js';

const id = z.string().min(1).max(100);
export const selection = z.object({ lines: z.array(z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('PRODUCT'), productId: id, quantity: z.number().int().min(1).max(100) }).strict(),
  z.object({ kind: z.literal('COMBO'), comboId: id, quantity: z.number().int().min(1).max(100) }).strict(),
])).min(1).max(30) }).strict();
export type Selection = z.infer<typeof selection>;
export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function cents(value: string) {
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(value)) throw new AppError(422, 'INVALID_PRICE', 'Product price is not a valid nonnegative monetary amount');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}
export function money(value: bigint) {
  if (value < 0n || value > 999999999999999999n) throw new AppError(422, 'PRICE_OVERFLOW', 'Order amount exceeds the supported limit');
  return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
}
export const erpReceipt = z.object({
  legacyPreOrderId: z.string().regex(/^[1-9]\d{0,18}$/).refine(value => BigInt(value) <= 9223372036854775807n),
  lines: z.array(z.object({ orderItemId: id, componentId: id.nullable(), legacySNo: z.number().int().positive().max(2147483647) }).strict()).min(1).max(900),
}).strict();
