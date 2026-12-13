import { expect, test } from '@playwright/test';

/** Captures key screens for design review (saved under test-results/screens). */
const email = process.env.E2E_ADMIN_EMAIL ?? '';
const password = process.env.E2E_ADMIN_PASSWORD ?? '';

test('capture key screens', async ({ page }, info) => {
  // Many full-page screenshots: allow more than the default per-test timeout.
  test.setTimeout(300_000);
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

  await page.goto('/finance/accounts');
  await expect(page.getByText('Accounts Receivable')).toBeVisible();
  await shot('chart-of-accounts');

  await page.goto('/finance/journals');
  await expect(page.getByRole('heading', { name: 'Journal Entries' })).toBeVisible();
  await shot('journals');

  await page.goto('/finance/journals/new');
  await expect(page.getByRole('heading', { name: 'New journal entry' })).toBeVisible();
  await shot('journal-editor');

  await page.goto('/finance/invoices/new');
  await expect(page.getByRole('heading', { name: 'New invoice' })).toBeVisible();
  await page.getByLabel('Line 1 description').fill('Annual maintenance');
  await page.getByLabel('Line 1 price').fill('18000');
  await page.getByLabel('Line 1 tax type').selectOption('CGST_SGST');
  await page.getByLabel('Line 1 tax rate percent').fill('18');
  await shot('invoice-editor');

  await page.goto('/finance/receivables');
  await expect(page.getByRole('heading', { name: 'Receivables' })).toBeVisible();
  await shot('receivables');

  await page.goto('/?period=fy');
  await expect(page.getByText('Revenue vs expenses')).toBeVisible();
  await page.waitForTimeout(800);
  await shot('dashboard');

  await page.goto('/finance/trial-balance');
  await expect(page.getByRole('heading', { name: 'Trial Balance' })).toBeVisible();
  await expect(page.getByText('Total', { exact: true })).toBeVisible();
  await shot('trial-balance');

  await page.goto('/infrastructure/websites');
  await expect(page.getByRole('heading', { name: 'Websites' })).toBeVisible();
  await shot('websites');

  await page.goto('/infrastructure/renewals?days=365');
  await expect(page.getByRole('heading', { name: 'Renewals & Expiry' })).toBeVisible();
  await shot('renewals');

  await page.goto('/notifications');
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  await shot('notifications');

  await page.goto('/amc/plans');
  await expect(page.getByRole('heading', { name: 'Maintenance Plans' })).toBeVisible();
  await shot('amc-plans');

  await page.goto('/amc/contracts?status=');
  await expect(page.getByRole('heading', { name: 'AMC Contracts' })).toBeVisible();
  await shot('amc-contracts');
  const first = page.getByRole('link', { name: /^AMC\// }).first();
  if (await first.isVisible()) {
    await first.click();
    await expect(page.getByText('Billing cycles')).toBeVisible();
    await shot('amc-contract');
  }

  await page.goto('/finance/razorpay');
  await expect(page.getByRole('heading', { name: 'Razorpay', exact: true })).toBeVisible();
  await shot('razorpay');

  for (const [path, name, heading] of [
    ['/projects', 'projects', 'Projects'],
    ['/marketing/contracts', 'marketing', 'Digital Marketing'],
    ['/training/batches', 'training-batches', 'Training Batches'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await shot(name);
  }
  for (const [path, name] of [
    ['/projects', 'project'],
    ['/marketing/contracts', 'marketing-contract'],
    ['/training/batches', 'training-batch'],
  ] as const) {
    await page.goto(path);
    const link = page.locator('tbody a').first();
    await expect(link).toBeVisible();
    await link.click();
    await page.waitForLoadState('networkidle');
    await shot(name);
  }

  for (const [path, name, heading] of [
    ['/sales/pipeline', 'pipeline', 'Sales Pipeline'],
    ['/people/payroll', 'payroll', 'Monthly Payroll'],
    ['/software', 'software', 'Software Subscriptions'],
    ['/finance/purchase-orders', 'purchase-orders', 'Purchase Orders'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await shot(name);
  }

  for (const [path, name, heading] of [
    ['/finance/balance-sheet', 'balance-sheet', 'Balance Sheet'],
    ['/finance/cash-flow', 'cash-flow', 'Cash Flow Statement'],
    ['/finance/recurring-revenue', 'recurring-revenue', 'Recurring Revenue'],
    ['/system/jobs', 'jobs', 'Background Jobs'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await shot(name);
  }
});
