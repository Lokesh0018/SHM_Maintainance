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

test.describe('income workflow', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'Document editing is a desktop workflow; mobile covers navigation.',
  );

  // Invoice pages were removed at the owner's request (2026-12-15): money in is recorded as a
  // receipt against the client (held as an advance until something is billed).
  test('client → receipt held as advance → receivables and dashboard', async ({ page }) => {
    const name = `E2E Client ${Date.now()}`;
    await signIn(page);

    // Client
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Clients' })
      .click();
    await page.getByRole('button', { name: 'New client' }).first().click();
    await page.getByLabel(/Client \/ business name/).fill(name);
    await page.getByRole('button', { name: 'Create client' }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByRole('link', { name: 'New invoice' })).toHaveCount(0);

    // Receipt with nothing to allocate: held as a customer advance
    await page.goto('/finance/payments/new');
    await page.getByRole('button', { name: 'Money in (client)' }).click();
    await page.getByLabel('Find client').fill(name);
    await page.getByLabel('Client', { exact: true }).selectOption({ label: name });
    await page.getByLabel('Amount (₹)').fill('8000');
    await expect(page.getByText('Held as customer advance')).toBeVisible();
    await page.getByRole('button', { name: 'Record receipt' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Receipt RCT\//);

    // Receivables on the Sales page reconcile and include the client
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Sales' })
      .click();
    await page.getByRole('tab', { name: 'Receivables' }).click();
    await expect(page.getByText('Reconciled to ledger')).toBeVisible();
    await expect(page.getByRole('link', { name })).toBeVisible();

    // Dashboard renders real figures
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Dashboard' })
      .click();
    await expect(page.getByRole('heading', { name: 'Revenue mix' })).toBeVisible();
    await expect(page.getByText('Revenue vs expenses')).toBeVisible();
  });
});
