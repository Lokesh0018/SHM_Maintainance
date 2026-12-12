import { SUPER_ADMIN_ROLE } from '@businessos/shared';
import { generateSync } from 'otplib';
import { pino } from 'pino';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { createDb, type Db } from '../../src/lib/db.js';
import { hashPassword } from '../../src/lib/password.js';
import { testEnv } from '../test-env.js';

export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct-horse-battery-staple';

export function createTestContext(envOverrides: Record<string, string> = {}) {
  const env = testEnv(envOverrides);
  const db = createDb(env.DATABASE_URL, 4);
  const app = createApp({ db, env, logger: pino({ level: 'silent' }) }, { disableRateLimit: true });
  return { env, db, app };
}

/** Deletes mutable data between tests (reference data from the seed is kept). */
export async function resetData(db: Db): Promise<void> {
  await db.auditLog.deleteMany();
  await db.userSession.deleteMany();
  await db.loginAttempt.deleteMany();
  await db.userTotp.deleteMany();
  // Users who own ledger history cannot be deleted (posted entries are immutable by design).
  const removable = {
    journalsCreated: { none: {} },
    journalsPosted: { none: {} },
    periodsClosed: { none: {} },
  };
  await db.userRole.deleteMany({ where: { user: removable } });
  await db.user.deleteMany({ where: removable });
  await db.companySettings.update({
    where: { id: 1 },
    data: { legalName: 'SHM Technologies', displayName: 'SHM Technologies', gstin: null },
  });
}

export async function createUser(
  db: Db,
  opts: { email?: string; superAdmin?: boolean; mustChangePassword?: boolean } = {},
) {
  const user = await db.user.create({
    data: {
      email: opts.email ?? 'admin@example.com',
      name: 'Test Admin',
      passwordHash: await hashPassword(PASSWORD),
      mustChangePassword: opts.mustChangePassword ?? false,
    },
  });
  if (opts.superAdmin ?? true) {
    const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
    await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
  }
  return user;
}

export interface Session {
  agent: ReturnType<typeof request.agent>;
  csrf: string;
}

/** Signs in with a cookie-keeping agent and returns it with the CSRF token. */
export async function signIn(
  app: Express,
  email = 'admin@example.com',
  password = PASSWORD,
): Promise<Session> {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/v1/auth/login')
    .set('Origin', ORIGIN)
    .send({ email, password });
  if (res.status !== 200)
    throw new Error(`Sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, csrf: res.body.data.csrfToken as string };
}

/** A TOTP code for the next time step (accepted within tolerance, never a replay of the current one). */
export function nextTotp(secret: string, stepsAhead = 1): string {
  return generateSync({
    strategy: 'totp',
    secret,
    epoch: Math.floor(Date.now() / 1000) + 30 * stepsAhead,
  });
}
