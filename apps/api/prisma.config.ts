import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads DATABASE_URL from schema.prisma; it is configured here.
// `prisma generate` and `prisma migrate diff` work without a database, so the URL is optional.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx --conditions=@businessos/source prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
    ...(process.env.SHADOW_DATABASE_URL
      ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL }
      : {}),
  },
});
