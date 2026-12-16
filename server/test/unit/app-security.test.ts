import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { PUBLIC_ROUTE_ALLOWLIST, allRoutes } from '../../src/routes.js';
import { testEnv } from '../test-env.js';

// These tests never reach the database: every request is rejected before a query runs.
// The client connects lazily, so an unreachable URL is fine here.
const env = testEnv({ DATABASE_URL: 'mysql://nobody:nothing@127.0.0.1:1/none' });
const app = createApp(
  { db: createDb(env.DATABASE_URL, 1), env, logger: pino({ level: 'silent' }) },
  { disableRateLimit: true },
);

const key = (r: { method: string; path: string }) => `${r.method.toUpperCase()} ${r.path}`;

describe('route security inventory', () => {
  it('only allow-listed routes are public', () => {
    const publicRoutes = allRoutes.filter((r) => r.access.kind === 'public').map(key);
    expect(publicRoutes.sort()).toEqual([...PUBLIC_ROUTE_ALLOWLIST].sort());
  });

  it('route keys are unique', () => {
    const keys = allRoutes.map(key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  const protectedRoutes = allRoutes.filter((r) => r.access.kind !== 'public');
  it.each(protectedRoutes.map((r) => [key(r), r] as const))(
    '%s rejects anonymous requests with 401',
    async (_k, route) => {
      const path = route.path.replace(/:([A-Za-z0-9_]+)/g, 'x');
      const res = await request(app)[route.method](`/api/v1${path}`).send({});
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
      expect(res.headers['cache-control']).toBeUndefined();
    },
  );

  it('rejects anonymous requests carrying an unknown session cookie format', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `bos_session=${'x'.repeat(300)}`);
    expect(res.status).toBe(401);
  });
});

describe('cross-origin protection', () => {
  it('rejects unsafe requests from a foreign Origin', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_FAILED');
  });

  it('rejects browser cross-site requests without Origin', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
  });
});

describe('validation and errors', () => {
  it('validates the login body before touching the database', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path).sort();
    expect(paths).toEqual(['email', 'password']);
  });

  it('returns a JSON 400 for malformed JSON', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('returns 413 for oversized bodies', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(1_100_000) }));
    expect(res.status).toBe(413);
  });

  it('returns a JSON 404 for unknown API routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(typeof res.body.error.requestId).toBe('string');
  });

  it('liveness does not depend on the database', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok' } });
  });

  it('readiness reports 503 when the database is unreachable', async () => {
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(503);
  }, 20_000);
});

describe('security headers', () => {
  it('sets hardening headers and hides the framework', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});
