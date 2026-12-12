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

test.describe('AMC contracts', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'Record editing is a desktop workflow; mobile covers navigation.',
  );

  test('plan → contract → invoice a cycle → Razorpay reports its real state', async ({ page }) => {
    const stamp = Date.now();
    const client = `E2E AMC Client ${stamp}`;
    const plan = `E2E Annual Care ${stamp}`;
    await signIn(page);

    await page.goto('/clients');
    await page.getByRole('button', { name: 'New client' }).first().click();
    await page.getByLabel(/Client \/ business name/).fill(client);
    await page.getByRole('button', { name: 'Create client' }).click();
    await expect(page.getByRole('heading', { name: client })).toBeVisible();

    // Plan with live GST preview
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Maintenance Plans' })
      .click();
    await page.getByRole('button', { name: 'New plan' }).click();
    await page.getByLabel(/Plan name/).fill(plan);
    await page.getByLabel(/Price per cycle/).fill('12000');
    await expect(page.getByRole('dialog').getByText('₹14,160.00')).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('cell', { name: plan, exact: true })).toBeVisible();

    // Manual contract from the plan
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Contracts' })
      .click();
    await page.getByRole('button', { name: 'New contract' }).click();
    await page.getByLabel(/^Find client/).fill(client);
    await expect(page.getByRole('option', { name: client })).toBeAttached();
    await page.getByLabel(/^Client/).selectOption({ label: client });
    await page.getByLabel(/^Plan/).selectOption({ label: plan });
    await expect(page.getByLabel(/Agreed price/)).toHaveValue('12000.00');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^AMC\/\d{2}-\d{2}\/\d{5}$/);

    // Invoice the first cycle: invoiced and outstanding, nothing collected
    await page.getByRole('button', { name: 'Invoice next cycle' }).click();
    await expect(page.getByText('Invoice issued for the next cycle')).toBeVisible();
    await expect(page.getByRole('link', { name: /^INV\// })).toBeVisible();
    await expect(page.getByText('₹14,160.00').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Invoice next cycle' })).toHaveCount(0);

    // Switching to Razorpay without keys: the app says so instead of pretending
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('combobox', { name: 'Billing', exact: true }).selectOption('RAZORPAY');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Set up autopay' }).click();
    await expect(page.getByText(/Razorpay is not configured/)).toBeVisible();
    await expect(
      page.getByText('Autopay status is the mandate, not money.', { exact: false }),
    ).toBeVisible();

    await page.goto('/finance/razorpay');
    await expect(page.getByText('API keys not set')).toBeVisible();
    await expect(page.getByText('Reconciled')).toBeVisible();
  });
});
