import { expect, test } from '@playwright/test';

const email = process.env.E2E_ADMIN_EMAIL ?? '';
const password = process.env.E2E_ADMIN_PASSWORD ?? '';

test.beforeAll(() => {
  if (!email || !password)
    throw new Error('Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run end-to-end tests.');
});

test('unauthenticated users are sent to the login page', async ({ page }) => {
  await page.goto('/audit-logs');
  await expect(page).toHaveURL(/\/login\?next=%2Faudit-logs/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('wrong password shows a generic error', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('definitely-not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid email or password');
});

test('admin signs in, navigates and signs out', async ({ page, isMobile }) => {
  await page.goto('/audit-logs');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  // Returns to the page originally requested.
  await expect(page.getByRole('heading', { name: 'Audit Logs' })).toBeVisible();
  await expect(page.getByText('auth.login').first()).toBeVisible();

  // Navigate via the sidebar (desktop) or drawer (mobile).
  if (isMobile) {
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Dashboard' }).click();
  } else {
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Dashboard' })
      .click();
  }
  await expect(page.getByText('System status')).toBeVisible();
  await expect(page.getByText('Operational')).toBeVisible();

  await page.getByRole('button', { name: /open account menu/i }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  // The old session no longer works.
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});
