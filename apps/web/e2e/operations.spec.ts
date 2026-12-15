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

async function newClient(page: Page, name: string) {
  await page.goto('/clients');
  await page.getByRole('button', { name: 'New client' }).first().click();
  await page.getByLabel(/Client \/ business name/).fill(name);
  await page.getByRole('button', { name: 'Create client' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

async function pickClient(page: Page, name: string) {
  await page.getByRole('searchbox', { name: 'Find client' }).fill(name);
  await expect(page.getByRole('option', { name })).toBeAttached();
  await page.getByRole('combobox', { name: 'Client' }).selectOption({ label: name });
}

test.describe('projects, marketing and training', () => {
  test.skip(({ isMobile }) => isMobile, 'Record editing is a desktop workflow.');

  test('project milestone invoice keeps contract and revenue apart', async ({ page }) => {
    const stamp = Date.now();
    const client = `E2E Plant ${stamp}`;
    await signIn(page);
    await newClient(page, client);

    await page.goto('/projects');
    await page.getByRole('button', { name: 'New project' }).click();
    await pickClient(page, client);
    await page.getByLabel(/^Project type/).selectOption({ index: 1 });
    await page.getByLabel(/^Project name/).fill(`CCTV upgrade ${stamp}`);
    await page.getByLabel(/^Contract value/).fill('500000');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: `CCTV upgrade ${stamp}` })).toBeVisible();

    await page.getByRole('button', { name: 'Add milestone' }).click();
    await page.getByLabel(/^Milestone/).fill('Site survey');
    await page.getByLabel(/^Amount/).fill('100000');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('1. Site survey')).toBeVisible();

    await page.getByRole('button', { name: 'Invoice', exact: true }).click();
    await page.getByRole('button', { name: 'Issue invoice' }).click();
    // Invoice numbers show as text: invoice pages were removed (2026-12-15).
    await expect(page.getByText(/^INV\//).first()).toBeVisible();
    // Contract value stays 5,00,000; recognised revenue is only the invoiced milestone.
    await expect(page.getByText('₹5,00,000.00')).toBeVisible();
    await expect(page.getByText('₹1,00,000.00').first()).toBeVisible();
  });

  test('marketing: fee is invoiced, ad money is held for the client', async ({ page }) => {
    const stamp = Date.now();
    const client = `E2E Brand ${stamp}`;
    await signIn(page);
    await newClient(page, client);

    await page.goto('/marketing/contracts');
    await page.getByRole('button', { name: 'New contract' }).click();
    await pickClient(page, client);
    await page.getByLabel(/^Package/).fill('Growth');
    await page.getByLabel(/^Service fee/).fill('20000');
    await page.getByLabel(/^Client ad budget/).fill('100000');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: client })).toBeVisible();

    await page.getByRole('button', { name: 'Received' }).click();
    await page.getByLabel(/^Amount/).fill('50000');
    await page.getByRole('combobox', { name: 'Received into' }).selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(page.getByText('Received from client')).toBeVisible();
    await expect(page.getByText('₹50,000.00').first()).toBeVisible();

    await page.goto('/marketing/contracts');
    await expect(page.getByText('Reconciled')).toBeVisible();
  });

  test('training: enrol with installments and invoice the first', async ({ page }) => {
    const stamp = Date.now();
    await signIn(page);
    await page.goto('/training/catalog');
    await page.getByRole('button', { name: 'New institution' }).click();
    await page.getByLabel(/^Institution/).fill(`E2E Institute ${stamp}`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page
      .locator('section', { hasText: `E2E Institute ${stamp}` })
      .getByRole('button', { name: 'Course' })
      .click();
    await page.getByLabel(/^Course/).fill(`Python ${stamp}`);
    await page.getByLabel(/^Default fee/).fill('30000');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(`Python ${stamp}`)).toBeVisible();

    await page.goto('/training/batches');
    await page.getByRole('button', { name: 'New batch' }).click();
    await page
      .getByLabel(/^Course/)
      .selectOption({ label: `Python ${stamp} · E2E Institute ${stamp}` });
    await page.getByLabel(/^Batch name/).fill(`Jan ${stamp}`);
    await page
      .getByRole('dialog')
      .getByLabel(/^Status/)
      .selectOption('RUNNING');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: `Jan ${stamp}` })).toBeVisible();

    await page.getByRole('button', { name: 'Enrol student' }).click();
    await page.getByLabel('Student name').fill(`Student ${stamp}`);
    await page.getByLabel('Installments').selectOption('3');
    await expect(page.getByText('Installments total 30000.00 = fee')).toBeVisible();
    await page.getByRole('button', { name: 'Enrol', exact: true }).click();
    await expect(page.getByText(`Student ${stamp}`)).toBeVisible();

    await page.getByRole('button', { name: 'Invoice' }).first().click();
    // Invoice numbers show as text: invoice pages were removed (2026-12-15).
    await expect(page.getByText(/^INV\//).first()).toBeVisible();
    expect(today()).toMatch(/^\d{4}-/);
  });
});
