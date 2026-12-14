import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pino } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { testEnv } from '../test-env.js';

/** Shared-hosting mode: the API process also serves the built web app (SERVE_WEB_DIR). */
const dir = mkdtempSync(path.join(tmpdir(), 'bos-web-'));
mkdirSync(path.join(dir, 'assets'));
writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
writeFileSync(path.join(dir, 'favicon.png'), 'png');

const env = testEnv({
  DATABASE_URL: 'mysql://nobody:nothing@127.0.0.1:1/none',
  SERVE_WEB_DIR: dir,
});
const app = createApp(
  { db: createDb(env.DATABASE_URL, 1), env, logger: pino({ level: 'silent' }) },
  { disableRateLimit: true },
);

describe('serving the web app from the API process', () => {
  it('serves index.html for app routes, never cached, with security headers', async () => {
    for (const url of ['/', '/finance/invoices', '/login']) {
      const res = await request(app).get(url);
      expect(res.status).toBe(200);
      expect(res.text).toContain('id="root"');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    }
  });

  it('caches hashed assets for a year and 404s missing ones instead of returning HTML', async () => {
    const ok = await request(app).get('/assets/app-abc123.js');
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toContain('immutable');
    expect((await request(app).get('/assets/missing.js')).status).toBe(404);
  });

  it('serves other static files and keeps the API separate', async () => {
    expect((await request(app).get('/favicon.png')).status).toBe(200);
    const api = await request(app).get('/api/v1/nope');
    expect(api.status).toBe(404);
    expect(api.body.error.code).toBe('NOT_FOUND');
    expect((await request(app).get('/api/v1/health')).body).toEqual({ data: { status: 'ok' } });
  });
});
