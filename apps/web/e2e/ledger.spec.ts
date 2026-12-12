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

test.describe('ledger workflow', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'Journal entry editing is a desktop workflow; mobile covers navigation.',
  );

  test('draft, post, report and reverse a journal entry', async ({ page }) => {
    const ref = `E2E ${Date.now()}`;
    await signIn(page);

    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Journal Entries' })
      .click();
    await page.getByRole('link', { name: 'New journal' }).click();
    await page.getByLabel('Description').fill(`${ref} owner capital introduced`);

    await page.getByLabel('Line 1 account').selectOption({ label: '1010 · Bank' });
    await page.getByLabel('Line 1 debit').fill('25000');
    await page.getByLabel('Line 2 account').selectOption({ label: "3000 · Owner's Capital" });
    await page.getByLabel('Line 2 credit').fill('24000');
    await expect(page.getByRole('status').filter({ hasText: 'Out of balance' })).toContainText(
      '1,000.00',
    );
    await expect(page.getByRole('button', { name: 'Post to ledger' })).toBeDisabled();

    await page.getByLabel('Line 2 credit').fill('25000');
    await expect(page.getByRole('status').filter({ hasText: 'Balanced' })).toBeVisible();
    await page.getByRole('button', { name: 'Post to ledger' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Post entry' }).click();

    // Posted view: read-only, numbered.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^JV\/\d{2}-\d{2}\/\d{6}$/);
    const entryNumber = (await page.getByRole('heading', { level: 1 }).textContent()) ?? '';
    await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible(); // status badge
    await expect(page.getByRole('button', { name: 'Post to ledger' })).toHaveCount(0);

    // Trial balance stays balanced and includes the bank.
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Trial Balance' })
      .click();
    await expect(page.getByText('Balanced', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: /1010\s*Bank/ }).click();
    await expect(page.getByRole('heading', { name: 'General Ledger' })).toBeVisible();
    await expect(page.getByRole('link', { name: entryNumber })).toBeVisible();

    // Reverse it.
    await page.getByRole('link', { name: entryNumber }).click();
    await page.getByRole('button', { name: 'Reverse' }).click();
    await page.getByLabel('Reason').fill('E2E reversal check');
    await page.getByRole('button', { name: 'Post reversal' }).click();
    await expect(page.getByText(/^Reversal of /).first()).toBeVisible();
    await page.getByRole('link', { name: entryNumber }).click();
    await expect(page.getByText('Reversed', { exact: true })).toBeVisible();
  });

  test('chart of accounts lists the seeded accounts with roles', async ({ page }) => {
    await signIn(page);
    await page.goto('/finance/accounts');
    await expect(page.getByRole('heading', { name: 'Chart of Accounts' })).toBeVisible();
    await expect(page.getByText('Accounts Receivable')).toBeVisible();
    await expect(page.getByText('ACCOUNTS_RECEIVABLE')).toBeVisible();
  });
});
