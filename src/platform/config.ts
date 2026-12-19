import 'dotenv/config';
import { z } from 'zod';

export const config = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  MAX_INFLIGHT_REQUESTS: z.coerce.number().int().min(1).max(10000).default(200),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(200).default(20),
  DB_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  CATALOG_CACHE_TTL_MS: z.coerce.number().int().min(0).max(60000).default(10000),
  ADMIN_API_TOKEN: z.string().optional(),
  ERP_GATEWAY_URL: z.url().optional(),
  ERP_GATEWAY_TOKEN: z.string().optional(),
}).parse(process.env);
