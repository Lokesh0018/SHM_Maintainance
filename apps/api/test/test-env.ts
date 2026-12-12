import { loadEnv, type Env } from '../src/config/env.js';

/** Test configuration. Secrets here are throwaway test values, never used outside tests. */
export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    APP_ORIGIN: 'http://localhost:5173',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'mysql://unused:unused@127.0.0.1:3306/unused',
    CSRF_SECRET: 'test-csrf-secret-test-csrf-secret-0123456789',
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    LOG_LEVEL: 'silent',
    ATTACHMENTS_DIR: 'storage/test-attachments',
    ...overrides,
  });
}
