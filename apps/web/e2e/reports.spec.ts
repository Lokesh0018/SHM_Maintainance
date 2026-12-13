import { expect, test, type Page } from '@playwright/test';

const email = process.env.E2E_ADMIN_EMAIL ?? '';
const password = process.env.E2E_ADMIN_PASSWORD ?? '';
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('System status')).toBeVisible();
}

test.describe('reports, jobs and statement import', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop workflow.');

  test('statements reconcile and export', async ({ page }) => {
    await signIn(page);
    await page.goto('/finance/balance-sheet');
    await expect(page.getByText('Assets = liabilities + equity')).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'CSV' }).click();
    expect((await download).suggestedFilename()).toMatch(/^balance-sheet_\d{4}-\d{2}-\d{2}\.csv$/);
    const xlsx = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Excel' }).click();
    expect((await xlsx).suggestedFilename()).toMatch(/\.xlsx$/);

    await page.goto('/finance/cash-flow');
    await expect(page.getByText('Reconciled to cash balances')).toBeVisible();
    await page.goto('/finance/recurring-revenue');
    await expect(page.getByText('AMC contracted MRR')).toBeVisible();
    await page.goto('/finance/renewal-forecast');
    await expect(page.getByRole('heading', { name: 'Renewal Forecast' })).toBeVisible();
  });

  test('jobs can be run again safely and email shows its real state', async ({ page }) => {
    await signIn(page);
    await page.goto('/system/jobs');
    const row = page.locator('li', { hasText: 'Operations reminders' });
    await row.getByRole('button', { name: 'Run now' }).click();
    await expect(page.getByText('Operations reminders finished')).toBeVisible();
    await expect(row.getByText('OK')).toBeVisible();
    // Financial invariants over everything the browser suite has posted.
    await expect(page.getByText(/All \d+ checks pass/)).toBeVisible();
    await page.goto('/settings/email');
    await expect(page.getByText('SMTP not set')).toBeVisible();
  });

  test('bank statement CSV import skips duplicates', async ({ page }) => {
    await signIn(page);
    await page.goto('/finance/bank-accounts');
    await page.getByRole('main').getByRole('link').filter({ hasText: '1010' }).first().click();
    await expect(page.getByText('Import bank statement (CSV)')).toBeVisible();
    const csv = `Date,Narration,Withdrawal,Deposit\n${today()},E2E charge ${String(Date.now())},11.80,\n`;
    const file = { name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) };
    await page.locator('input[type=file][accept*=csv]').setInputFiles(file);
    await expect(page.getByText('1 of 1 rows ready.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Import 1 rows' }).click();
    await expect(page.getByText('1 line(s) imported')).toBeVisible();
    await page.locator('input[type=file][accept*=csv]').setInputFiles(file);
    await page.getByRole('button', { name: 'Import 1 rows' }).click();
    await expect(page.getByText('0 line(s) imported, 1 already there')).toBeVisible();
  });
});
