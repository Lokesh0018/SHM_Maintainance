import { expect, test, type Page } from '@playwright/test';

const email = process.env.E2E_ADMIN_EMAIL ?? '';
const password = process.env.E2E_ADMIN_PASSWORD ?? '';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('System status')).toBeVisible();
}

const inDays = (n: number) =>
  new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

test.describe('websites and renewals', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'Record editing is a desktop workflow; mobile covers navigation.',
  );

  test('website → domain → reminder → renewal → attachment', async ({ page }) => {
    const site = `E2E Site ${Date.now()}`;
    const domain = `e2e${Date.now()}.example.com`;
    await signIn(page);

    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Manage websites' })
      .click();
    await page.getByRole('button', { name: 'New website' }).click();
    await page.getByLabel(/Website \/ project name/).fill(site);
    await page.getByRole('button', { name: 'Save website' }).click();
    await expect(page.getByRole('heading', { name: site })).toBeVisible();

    // Domain expiring in 5 days
    await page.getByRole('button', { name: 'Add' }).first().click();
    await page.getByLabel(/^Domain/).fill(domain);
    await page.getByLabel(/Expires on/).fill(inDays(5));
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(domain)).toBeVisible();
    await expect(page.getByText('5d left')).toBeVisible();

    // Run the reminder job; the bell shows the alert
    await page.goto('/settings/reminders');
    await page.getByRole('button', { name: 'Check expiry dates now' }).click();
    await expect(page.getByText(/new reminder/)).toBeVisible();
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(
      page.getByText(`Domain ${domain} expires in 5 days`, { exact: false }),
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // Renew from the website page (the old Renewals page was removed, 2026-12-16)
    await page.goto('/infrastructure/websites');
    await page.getByRole('link', { name: site }).click();
    const row = page.getByRole('listitem').filter({ hasText: domain });
    await row.getByRole('button', { name: 'Renew' }).click();
    await page.getByLabel(/New expiry date/).fill(inDays(370));
    await page.getByRole('button', { name: 'Record renewal' }).click();
    await expect(page.getByText('5d left')).toHaveCount(0);

    // History and attachment on the website page
    await page.goto('/infrastructure/websites');
    await page.getByRole('link', { name: site }).click();
    await expect(page.getByText(/→/).first()).toBeVisible();
    await page
      .getByLabel('Choose a file to attach')
      .setInputFiles({ name: 'contract.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByText('contract.png')).toBeVisible();
  });
});
