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

  test('client → invoice → partial receipt → receivables and dashboard', async ({ page }) => {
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

    // Invoice with live totals
    await page.getByRole('link', { name: 'New invoice' }).click();
    await page.getByLabel('Line 1 description').fill('Website redesign');
    await page.getByLabel('Line 1 business line').selectOption({ label: 'Website services' });
    await page.getByLabel('Line 1 quantity').fill('2');
    await page.getByLabel('Line 1 price').fill('12500');
    await page.getByLabel('Line 1 discount').fill('5000');
    await expect(page.getByText('₹20,000.00').first()).toBeVisible();
    await page.getByRole('button', { name: 'Issue invoice' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Issue invoice' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      /^Invoice INV\/\d{2}-\d{2}\/\d{5}$/,
    );

    // Partial receipt from the invoice
    await page.getByRole('link', { name: 'Record receipt' }).click();
    await expect(page.getByLabel('Amount (₹)')).toHaveValue('20000.00');
    await page.getByLabel('Amount (₹)').fill('8000');
    await page.getByRole('button', { name: 'Oldest first' }).click();
    await expect(page.getByText('Held as customer advance')).toBeVisible();
    await page.getByRole('button', { name: 'Record receipt' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Receipt RCT\//);

    // Invoice now part paid
    await page.getByRole('link', { name: /^INV\// }).click();
    await expect(page.getByText('Part paid')).toBeVisible();
    await expect(page.getByText('₹12,000.00').first()).toBeVisible();

    // Receivables reconcile and include the client
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Receivables' })
      .click();
    await expect(page.getByText('Reconciled to ledger')).toBeVisible();
    await expect(page.getByRole('link', { name })).toBeVisible();

    // Dashboard renders real figures
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Dashboard' })
      .click();
    await expect(page.getByText('Recognised revenue', { exact: true })).toBeVisible();
    await expect(page.getByText('Revenue vs expenses')).toBeVisible();
  });
});
