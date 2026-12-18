import { z } from 'zod';

const cursorShape = z.object({ id: z.string().min(1).max(100), createdAt: z.iso.datetime() }).strict();
export const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20),
  page: z.coerce.number().int().min(1).max(100).default(1),
  cursor: z.string().max(500).optional().transform((value, ctx) => {
    if (!value) return undefined;
    try { return cursorShape.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))); }
    catch { ctx.addIssue({ code: 'custom', message: 'Invalid pagination cursor' }); return z.NEVER; }
  }),
}).refine(v => !v.cursor || v.page === 1, 'Use cursor or page pagination, not both');
export function nextCursor(row: { id: string; createdAt: Date }) {
  return Buffer.from(JSON.stringify({ id: row.id, createdAt: row.createdAt.toISOString() })).toString('base64url');
}
