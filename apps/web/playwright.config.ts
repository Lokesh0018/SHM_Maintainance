import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the real API and MySQL (no mocks), on an isolated stack:
 * API on :4100 using the TEST database, web on :5174 proxying to it.
 * A throwaway admin with a random per-run password is created by apps/api/test/e2e-server.ts.
 */
// Override when another project already uses these ports, e.g. E2E_WEB_PORT=5184.
const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);
process.env.E2E_ADMIN_EMAIL ??= 'e2e-admin@businessos.test';
process.env.E2E_ADMIN_PASSWORD ??= `e2e-${randomBytes(18).toString('base64url')}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'pnpm --filter @businessos/api e2e:server',
      url: `http://127.0.0.1:${API_PORT}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      cwd: '../..',
      env: {
        E2E_API_PORT: String(API_PORT),
        E2E_APP_ORIGIN: `http://localhost:${WEB_PORT}`,
        E2E_ADMIN_EMAIL: process.env.E2E_ADMIN_EMAIL,
        E2E_ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD,
      },
    },
    {
      // Production bundle (vite preview reuses the dev proxy settings).
      // The bundle is built by `pnpm test:e2e` before Playwright starts; this only serves it.
      command: `pnpm --filter @businessos/web preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      cwd: '../..',
      env: { WEB_PORT: String(WEB_PORT), API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
