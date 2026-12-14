import { execSync } from 'node:child_process';
import { config } from 'dotenv';
import { parseMysqlUrl, createDb } from '../../src/lib/db.js';
import { seedReferenceData } from '../../prisma/seed.js';

/**
 * Prepares the dedicated test database: applies pending checked-in migrations (non-destructive)
 * and the reference seed. Each test file clears its own rows (helpers.resetData).
 * Refuses to run against any database whose name does not end in "_test".
 */
export default async function setup(): Promise<void> {
  config({ path: new URL('../../.env', import.meta.url), quiet: true });
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Integration tests need a real MySQL test database (see README: Local setup).',
    );
  }
  const { database } = parseMysqlUrl(url);
  if (!database.endsWith('_test')) {
    throw new Error(
      `Refusing to reset "${database}": the test database name must end with "_test".`,
    );
  }

  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url, SHADOW_DATABASE_URL: '' },
  });

  const db = createDb(url, 2);
  try {
    await db.$transaction(async (tx) => seedReferenceData(tx), {
      timeout: 120_000,
      maxWait: 30_000,
    });
  } finally {
    await db.$disconnect();
  }
}
