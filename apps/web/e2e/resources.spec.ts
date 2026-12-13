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

  test('lead → quotation → acceptance → order → draft invoice', async ({ page }) => {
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

    await page.getByRole('link', { name: 'New quotation' }).click();
    await page.getByLabel('Line 1 description').fill('E-commerce website build');
    await page.getByLabel('Line 1 business line').selectOption({ label: 'Website services' });
    await page.getByLabel('Line 1 price').fill('200000');
    await expect(page.getByText('₹2,36,000.00').first()).toBeVisible();
    await page.getByRole('button', { name: 'Save quotation' }).click();
    await expect(page.getByRole('heading', { name: /^Quotation QUO\// })).toBeVisible();

    await page.getByRole('button', { name: 'Mark sent' }).click();
    await page.getByRole('button', { name: 'Accepted' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await page.getByRole('button', { name: 'Create sales order' }).click();
    await expect(page.getByRole('heading', { name: /^Sales order SO\// })).toBeVisible();
    await expect(page.getByText('Commitment, not revenue')).toBeVisible();

    await page.getByRole('button', { name: 'Create invoice draft' }).click();
    await expect(page).toHaveURL(/\/finance\/invoices\//);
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
