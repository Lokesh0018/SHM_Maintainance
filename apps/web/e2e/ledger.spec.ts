import { expect, test, type Page } from '@playwright/test';

const email = process.env.E2E_ADMIN_EMAIL ?? '';
const password = process.env.E2E_ADMIN_PASSWORD ?? '';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('System status')).toBeVisible();
}

// Journal entry, chart of accounts and period pages were removed at the owner's request
// (2026-12-16); postings come from bills, payments, AMC and the other modules.
test.describe('ledger reports', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'Reports are covered on desktop; mobile covers navigation.',
  );

  test('trial balance stays balanced and drills into the general ledger', async ({ page }) => {
    await signIn(page);
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Trial Balance' })
      .click();
    await expect(page.getByText('Balanced', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: /1010\s*Bank/ }).click();
    await expect(page.getByRole('heading', { name: 'General Ledger' })).toBeVisible();
    await expect(page.getByText(/^(JV|RCT|PAY|TRF)\//).first()).toBeVisible();
  });
});
