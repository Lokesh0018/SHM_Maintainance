import { expect, test } from '@playwright/test';

/** Captures key screens for design review (saved under test-results/screens). */
const email = process.env.E2E_ADMIN_EMAIL ?? '';
const password = process.env.E2E_ADMIN_PASSWORD ?? '';

test('capture key screens', async ({ page }, info) => {
  const shot = (name: string) =>
    page.screenshot({
      path: `test-results/screens/${info.project.name}-${name}.png`,
      fullPage: true,
    });

  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await shot('login');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Operational')).toBeVisible();
  await shot('overview');

  await page.goto('/settings/company');
  await expect(page.getByLabel(/Legal name/)).toBeVisible();
  await shot('company-settings');

  await page.goto('/audit-logs');
  await expect(page.getByText('auth.login').first()).toBeVisible();
  await shot('audit-logs');
});
