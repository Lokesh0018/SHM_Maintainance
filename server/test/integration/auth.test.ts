import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { generateSync } from 'otplib';
import request from 'supertest';
import {
  ORIGIN,
  PASSWORD,
  createTestContext,
  createUser,
  nextTotp,
  resetData,
  signIn,
} from './helpers.js';

const { app, db } = createTestContext();

beforeEach(async () => {
  await resetData(db);
});
afterAll(async () => {
  await db.$disconnect();
});

function cookieHeader(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return (raw ?? []).join('; ');
}

describe('login', () => {
  it('signs in, sets a hardened cookie and returns user, permissions and CSRF token', async () => {
    await createUser(db);
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: 'Admin@Example.com', password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('authenticated');
    expect(res.body.data.user.permissions).toContain('settings:write');
    expect(res.body.data.csrfToken).toEqual(expect.any(String));
    const cookie = cookieHeader(res);
    expect(cookie).toMatch(/bos_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);

    const session = await db.userSession.findFirstOrThrow();
    const token = /bos_session=([^;]+)/.exec(cookie)?.[1] ?? '';
    expect(session.tokenHash).not.toBe(token); // only the hash is stored
    expect(session.tokenHash).toHaveLength(64);

    expect(await db.loginAttempt.count({ where: { success: true } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: 'auth.login' } })).toBe(1);
  });

  it('returns the same generic error for a wrong password and an unknown user', async () => {
    await createUser(db);
    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: 'nope-nope-nope' });
    const unknown = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@example.com', password: 'nope-nope-nope' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('locks the account after repeated failures, even for the right password', async () => {
    await createUser(db);
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin@example.com', password: 'wrong-password-x' });
    }
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@example.com', password: PASSWORD });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('rotates the session on every sign-in', async () => {
    await createUser(db);
    const { agent, csrf } = await signIn(app);
    const first = await db.userSession.findFirstOrThrow();

    // With a live session, even the public login route requires the CSRF token.
    const noToken = await agent
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: 'admin@example.com', password: PASSWORD });
    expect(noToken.status).toBe(403);

    const again = await agent
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', csrf)
      .send({ email: 'admin@example.com', password: PASSWORD });
    expect(again.status).toBe(200);
    const sessions = await db.userSession.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.id).not.toBe(first.id);
  });
});

describe('session protection', () => {
  it('requires the CSRF token for unsafe requests', async () => {
    await createUser(db);
    const { agent, csrf } = await signIn(app);
    const missing = await agent.post('/api/v1/auth/logout');
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe('CSRF_FAILED');
    const wrong = await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', 'x'.repeat(43));
    expect(wrong.status).toBe(403);

    const ok = await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', csrf);
    expect(ok.status).toBe(204);
    expect(await db.userSession.count()).toBe(0);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('expires idle sessions', async () => {
    await createUser(db);
    const { agent } = await signIn(app);
    await db.userSession.updateMany({ data: { lastSeenAt: new Date(Date.now() - 31 * 60_000) } });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect(await db.userSession.count()).toBe(0);
  });

  it('expires sessions at the absolute limit', async () => {
    await createUser(db);
    const { agent } = await signIn(app);
    await db.userSession.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('rejects users who lack the permission', async () => {
    await createUser(db, { superAdmin: false });
    const { agent } = await signIn(app);
    const res = await agent.get('/api/v1/settings/company');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects deactivated users immediately', async () => {
    await createUser(db);
    const { agent } = await signIn(app);
    await db.user.updateMany({ data: { isActive: false } });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  });
});

describe('password change', () => {
  it('forces a password change before anything else, then revokes other sessions', async () => {
    await createUser(db, { mustChangePassword: true });
    const a = await signIn(app);
    const b = await signIn(app);

    const blocked = await a.agent.get('/api/v1/system/status');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const weak = await a.agent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', a.csrf)
      .send({ currentPassword: PASSWORD, newPassword: 'short' });
    expect(weak.status).toBe(400);

    const changed = await a.agent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', a.csrf)
      .send({ currentPassword: PASSWORD, newPassword: 'an-even-longer-new-passphrase' });
    expect(changed.status).toBe(200);
    expect(changed.body.data.user.mustChangePassword).toBe(false);

    expect((await a.agent.get('/api/v1/system/status')).status).toBe(200);
    expect((await b.agent.get('/api/v1/auth/me')).status).toBe(401);
    expect(await db.auditLog.count({ where: { action: 'auth.password_changed' } })).toBe(1);
  });

  it('rejects a wrong current password', async () => {
    await createUser(db);
    const { agent, csrf } = await signIn(app);
    const res = await agent
      .post('/api/v1/auth/change-password')
      .set('X-CSRF-Token', csrf)
      .send({ currentPassword: 'not-my-password', newPassword: 'an-even-longer-new-passphrase' });
    expect(res.status).toBe(400);
  });
});

describe('two-factor authentication', () => {
  async function enableMfa() {
    await createUser(db);
    const s = await signIn(app);
    const setup = await s.agent.post('/api/v1/auth/2fa/setup').set('X-CSRF-Token', s.csrf);
    expect(setup.status).toBe(200);
    const secret = setup.body.data.secret as string;
    expect(setup.body.data.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);

    const stored = await db.userTotp.findFirstOrThrow();
    expect(stored.secretEncrypted).not.toContain(secret); // encrypted at rest

    const enabled = await s.agent
      .post('/api/v1/auth/2fa/enable')
      .set('X-CSRF-Token', s.csrf)
      .send({ code: generateSync({ strategy: 'totp', secret }) });
    expect(enabled.status).toBe(200);
    const recoveryCodes = enabled.body.data.recoveryCodes as string[];
    expect(recoveryCodes).toHaveLength(10);
    return { secret, recoveryCodes };
  }

  it('requires the second factor after the password', async () => {
    const { secret } = await enableMfa();
    const agent = request.agent(app);
    const login = await agent
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: 'admin@example.com', password: PASSWORD });
    expect(login.body.data.status).toBe('mfa_required');
    const csrf = login.body.data.csrfToken as string;

    const blocked = await agent.get('/api/v1/system/status');
    expect(blocked.status).toBe(401);
    expect(blocked.body.error.code).toBe('MFA_REQUIRED');

    const bad = await agent
      .post('/api/v1/auth/2fa/verify')
      .set('X-CSRF-Token', csrf)
      .send({ code: '000000' });
    expect(bad.status).toBe(400);

    const code = nextTotp(secret);
    const ok = await agent.post('/api/v1/auth/2fa/verify').set('X-CSRF-Token', csrf).send({ code });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('authenticated');
    expect((await agent.get('/api/v1/system/status')).status).toBe(200);

    // Replay of the same code is rejected.
    const again = request.agent(app);
    const login2 = await again
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: 'admin@example.com', password: PASSWORD });
    const replay = await again
      .post('/api/v1/auth/2fa/verify')
      .set('X-CSRF-Token', login2.body.data.csrfToken as string)
      .send({ code });
    expect(replay.status).toBe(400);
  });

  it('accepts each recovery code once', async () => {
    const { recoveryCodes } = await enableMfa();
    const code = recoveryCodes[0] ?? '';
    for (const expected of [200, 400]) {
      const agent = request.agent(app);
      const login = await agent
        .post('/api/v1/auth/login')
        .set('Origin', ORIGIN)
        .send({ email: 'admin@example.com', password: PASSWORD });
      const res = await agent
        .post('/api/v1/auth/2fa/verify')
        .set('X-CSRF-Token', login.body.data.csrfToken as string)
        .send({ recoveryCode: code });
      expect(res.status).toBe(expected);
    }
  });
});
