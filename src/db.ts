import 'dotenv/config';
import { PrismaMssql } from '@prisma/adapter-mssql';
import { PrismaClient } from './generated/prisma/client.js';
import { config } from './platform/config.js';

// Lazy initialization keeps health checks and API documentation independent of DB availability.
let client: PrismaClient | undefined;
export function getDb() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  if (!client) {
    // Preserve Prisma's connection-string parser (including brace-escaped
    // credentials). Explicit URL tuning takes precedence over these defaults.
    const defaults = { connectionLimit: config.DB_POOL_MAX, connectionTimeout: 5000, socketTimeout: config.DB_REQUEST_TIMEOUT_MS, poolTimeout: 5 };
    let connection = process.env.DATABASE_URL;
    for (const [key, value] of Object.entries(defaults)) {
      if (!new RegExp(`(?:^|;)\\s*${key}\\s*=`, 'i').test(connection)) connection += `;${key}=${value}`;
    }
    client = new PrismaClient({
      adapter: new PrismaMssql(connection),
      transactionOptions: { maxWait: 5000, timeout: 15000 },
    });
  }
  return client;
}
export async function disconnectDb() {
  await client?.$disconnect();
  client = undefined;
}
