import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  datasource: { url: process.env.DATABASE_URL ?? 'sqlserver://localhost:1433;database=nkadai;user=sa;password=LocalDevOnly_ChangeMe123!;encrypt=true;trustServerCertificate=true' },
});
