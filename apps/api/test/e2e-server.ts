/**
 * API server for Playwright end-to-end tests.
 * Runs against the dedicated TEST database only (name must end in "_test"), applies migrations,
 * clears identity/audit rows, seeds reference data and creates a throwaway admin whose password
 * is generated per run by playwright.config.ts (E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD).
 */
import { execSync } from 'node:child_process';
import { config } from 'dotenv';
import { pino } from 'pino';
import { SUPER_ADMIN_ROLE } from '@businessos/shared';
import { seedReferenceData } from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createDb, parseMysqlUrl } from '../src/lib/db.js';
import { hashPassword } from '../src/lib/password.js';

config({ path: new URL('../.env', import.meta.url), quiet: true });

const testUrl = process.env.TEST_DATABASE_URL;
const email = process.env.E2E_ADMIN_EMAIL;
const password = process.env.E2E_ADMIN_PASSWORD;
if (!testUrl || !email || !password) {
  throw new Error('TEST_DATABASE_URL, E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD are required.');
}
if (!parseMysqlUrl(testUrl).database.endsWith('_test')) {
  throw new Error('Refusing to run: the E2E database name must end with "_test".');
}

execSync('npx prisma migrate deploy', {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: testUrl },
});

const env = loadEnv({
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: testUrl,
  PORT: process.env.E2E_API_PORT ?? '4100',
  APP_ORIGIN: process.env.E2E_APP_ORIGIN ?? 'http://localhost:5174',
  LOG_LEVEL: 'warn',
});
const db = createDb(env.DATABASE_URL, 4);

// Users who own posted ledger entries cannot be deleted (by design), so the E2E admin is upserted.
const removable = {
  journalsCreated: { none: {} },
  journalsPosted: { none: {} },
  periodsClosed: { none: {} },
};
await db.$transaction(async (tx) => {
  await tx.auditLog.deleteMany();
  await tx.userSession.deleteMany();
  await tx.loginAttempt.deleteMany();
  await tx.userTotp.deleteMany();
  await tx.userRole.deleteMany({ where: { user: removable } });
  await tx.user.deleteMany({ where: { ...removable, NOT: { email } } });
  await seedReferenceData(tx);
});
const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
const passwordHash = await hashPassword(password);
await db.user.upsert({
  where: { email },
  create: { email, name: 'E2E Admin', passwordHash, roles: { create: { roleId: role.id } } },
  update: { name: 'E2E Admin', passwordHash, isActive: true, mustChangePassword: false },
});
const admin = await db.user.findUniqueOrThrow({ where: { email } });
await db.userRole.upsert({
  where: { userId_roleId: { userId: admin.id, roleId: role.id } },
  create: { userId: admin.id, roleId: role.id },
  update: {},
});

createApp({ db, env, logger: pino({ level: 'warn' }) }).listen(env.PORT, () => {
  console.log(`E2E API listening on ${env.PORT}`);
});
