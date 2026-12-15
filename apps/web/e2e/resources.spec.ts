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

test.describe('sales pipeline and payroll', () => {
  test.skip(({ isMobile }) => isMobile, 'Record editing is a desktop workflow.');

  test('lead → client', async ({ page }) => {
    const company = `E2E Prospect ${Date.now()}`;
    await signIn(page);
    await page.goto('/sales/pipeline');
    await page.getByRole('button', { name: 'New lead' }).click();
    await page.getByLabel(/^Company or person/).fill(company);
    await page.getByLabel(/^What they need/).fill('E-commerce website');
    await page.getByLabel(/^Estimated value/).fill('250000');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: company })).toBeVisible();

    await page.getByRole('button', { name: 'Create client from lead' }).click();
    await expect(page.getByRole('link', { name: company })).toBeVisible();

    // Quotations and sales orders were removed at the owner's request (2026-12-15).
    await expect(page.getByRole('link', { name: 'New quotation' })).toHaveCount(0);
  });

  test('employee → salary structure → accrue → pay', async ({ page }) => {
    const name = `E2E Staff ${Date.now()}`;
    await signIn(page);
    await page.goto('/people/employees');
    await page.getByRole('button', { name: 'Add employee' }).click();
    await page.getByLabel(/^Name/).fill(name);
    await page.getByLabel(/^Designation/).fill('Technician');
    await page.getByLabel(/^Joining date/).fill('2026-04-01');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();

    await page.getByRole('button', { name: 'Salary change' }).click();
    await page.getByLabel(/^Effective from/).fill('2026-04-01');
    await page.getByLabel(/^Basic/).fill('20000');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('No structure: payroll cannot be prepared.')).toHaveCount(0);

    await page.goto('/people/payroll');
    await page.getByRole('button', { name: 'Prepare drafts' }).click();
    const row = page.locator('li', { hasText: name });
    await row.getByRole('button', { name: 'Accrue' }).click();
    await expect(row.getByText('accrued', { exact: true }).first()).toBeVisible();
    await row.getByRole('button', { name: 'Pay' }).click();
    await page.getByRole('combobox', { name: 'Paid from' }).selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Record payment' }).click();
    await expect(row.getByText(/^SAL\//)).toBeVisible();
  });
});
