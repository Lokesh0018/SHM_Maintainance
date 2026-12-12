import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const base = {
  APP_ORIGIN: 'http://localhost:5173',
  DATABASE_URL: 'mysql://u:p@localhost:3306/db',
  CSRF_SECRET: 'x'.repeat(32),
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

describe('loadEnv', () => {
  it('applies safe defaults', () => {
    const env = loadEnv(base);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.apiDocsEnabled).toBe(true);
    expect(env.SESSION_IDLE_MINUTES).toBe(30);
  });

  it('fails fast with a readable message', () => {
    expect(() => loadEnv({ ...base, CSRF_SECRET: 'short' })).toThrow(/CSRF_SECRET/);
    expect(() => loadEnv({ ...base, DATA_ENCRYPTION_KEY: 'abc' })).toThrow(/32 bytes/);
    expect(() => loadEnv({ ...base, DATABASE_URL: 'postgres://x' })).toThrow(/mysql/);
  });

  it('enforces production rules', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/https/);
    expect(() =>
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://os.example.com',
        ENABLE_API_DOCS: 'true',
      }),
    ).toThrow(/API docs/);
    const prod = loadEnv({ ...base, NODE_ENV: 'production', APP_ORIGIN: 'https://os.example.com' });
    expect(prod.apiDocsEnabled).toBe(false);
    expect(prod.isProduction).toBe(true);
  });
});
