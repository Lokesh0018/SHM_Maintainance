import { SUPER_ADMIN_ROLE } from '@businessos/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { recoverAccount } from '../../src/modules/auth/recovery.service.js';
import { allRoutes } from '../../src/routes.js';
import { ORIGIN, PASSWORD, createTestContext, signIn, type Session } from './helpers.js';

/**
 * Phase 9 authorization suite, generated from the route registry so a new route is covered
 * automatically: anonymous callers get 401 on every non-public route, and a signed-in user without
 * permissions gets 403 on every permission-protected route (access is checked before the body).
 */
const { app, db } = createTestContext();
const NOBODY = 'no-permissions@example.com';
const ADMIN = 'authz-admin@example.com';
const ID = '01890000-0000-7000-8000-000000000000';
let nobody: Session;
let admin: Session;

const concrete = (path: string) => path.replace(/:name\b/g, 'x').replace(/:[A-Za-z]+/g, ID);
const call = (agent: ReturnType<typeof request>, method: string, path: string, csrf?: string) => {
  const url = `/api/v1${concrete(path)}`;
  const r = (agent as unknown as Record<string, (u: string) => request.Test>)[method]?.(url);
  if (!r) throw new Error(`No method ${method}`);
  r.set('Origin', ORIGIN);
  if (csrf) r.set('X-CSRF-Token', csrf);
  return method === 'get' || method === 'delete' ? r : r.send({});
};

beforeAll(async () => {
  const hash = await hashPassword(PASSWORD);
  for (const email of [NOBODY, ADMIN]) {
    await db.user.upsert({
      where: { email },
      create: { email, name: email, passwordHash: hash },
      update: { passwordHash: hash, isActive: true, mustChangePassword: false },
    });
    await db.loginAttempt.deleteMany({ where: { email } });
  }
  const nobodyUser = await db.user.findUniqueOrThrow({ where: { email: NOBODY } });
  await db.userRole.deleteMany({ where: { userId: nobodyUser.id } });
  const adminUser = await db.user.findUniqueOrThrow({ where: { email: ADMIN } });
  const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
  await db.userRole.upsert({
    where: { userId_roleId: { userId: adminUser.id, roleId: role.id } },
    create: { userId: adminUser.id, roleId: role.id },
    update: {},
  });
  nobody = await signIn(app, NOBODY);
  admin = await signIn(app, ADMIN);
});
afterAll(async () => {
  await db.$disconnect();
});

describe('authorization across every route', () => {
  const nonPublic = allRoutes.filter((r) => r.access.kind !== 'public');
  const permissionRoutes = allRoutes.filter((r) => r.access.kind === 'permission');

  it('covers the whole registry', () => {
    expect(nonPublic.length).toBeGreaterThan(150);
  });

  it('rejects anonymous callers on every non-public route (401)', async () => {
    const failures: string[] = [];
    for (const r of nonPublic) {
      const res = await call(request(app), r.method, r.path);
      if (res.status !== 401)
        failures.push(`${r.method.toUpperCase()} ${r.path} → ${String(res.status)}`);
    }
    expect(failures).toEqual([]);
  });

  it('rejects a signed-in user without the permission on every protected route (403)', async () => {
    const failures: string[] = [];
    for (const r of permissionRoutes) {
      const res = await call(nobody.agent, r.method, r.path, nobody.csrf);
      if (res.status !== 403)
        failures.push(`${r.method.toUpperCase()} ${r.path} → ${String(res.status)}`);
    }
    expect(failures).toEqual([]);
  });

  it('enforces module permissions inside shared endpoints too', async () => {
    for (const path of [
      `/cost-allocations?targetType=PROJECT&targetId=${ID}`,
      `/attachments?entityType=invoice&entityId=${ID}`,
    ]) {
      expect((await nobody.agent.get(`/api/v1${path}`)).status).toBe(403);
    }
  });
});

describe('upload content checks', () => {
  it('rejects markup and scripts disguised as images or documents', async () => {
    const site = await admin.agent
      .post('/api/v1/infrastructure/websites')
      .set('X-CSRF-Token', admin.csrf)
      .send({
        clientId: '',
        name: `Upload probe ${String(Date.now())}`,
        primaryUrl: '',
        techStack: '',
        environment: 'PRODUCTION',
        status: 'ACTIVE',
        notes: '',
      });
    expect(site.status).toBe(201);
    const id = site.body.data.id as string;
    for (const [name, content] of [
      ['logo.png', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
      ['report.pdf', '<html><script>alert(1)</script></html>'],
      ['notes.txt', '\u0000\u0001binary'],
    ] as const) {
      const res = await admin.agent
        .post('/api/v1/attachments')
        .set('X-CSRF-Token', admin.csrf)
        .field('entityType', 'website')
        .field('entityId', id)
        .attach('file', Buffer.from(content), name);
      expect([400, 415]).toContain(res.status);
    }
  });
});

describe('server-side account recovery', () => {
  it('resets password and two-factor, ends sessions, forces a change, and is audited', async () => {
    const email = `recover-${String(Date.now())}@example.com`;
    const user = await db.user.create({
      data: { email, name: 'Recover', passwordHash: await hashPassword(PASSWORD) },
    });
    await db.userTotp.create({
      data: { userId: user.id, secretEncrypted: 'x', enabledAt: new Date() },
    });

    await expect(recoverAccount(db, { email, resetTwoFactor: false })).rejects.toThrow(
      /Nothing to do/,
    );
    await expect(
      recoverAccount(db, { email, temporaryPassword: 'short', resetTwoFactor: true }),
    ).rejects.toThrow(/Temporary password/);

    const temp = 'Recovery-Temp-Passphrase-2026';
    const result = await recoverAccount(db, {
      email,
      temporaryPassword: temp,
      resetTwoFactor: true,
    });
    expect(result.actions).toEqual(['password_reset', 'two_factor_reset']);
    expect(await db.userTotp.findUnique({ where: { userId: user.id } })).toBeNull();

    const old = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email, password: PASSWORD });
    expect(old.status).toBe(401);
    const agent = request.agent(app);
    const ok = await agent
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email, password: temp });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.mustChangePassword).toBe(true);

    const audit = await db.auditLog.findFirst({
      where: { action: 'auth.account_recovered', entityId: user.id },
    });
    expect(audit?.metadata).toMatchObject({ via: 'server-cli' });
  });
});
