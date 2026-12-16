import { expect, test } from '@playwright/test';

/** Captures every screen in the application for design review (saved under test-results/screens). */
const email = process.env.E2E_ADMIN_EMAIL ?? '';
const password = process.env.E2E_ADMIN_PASSWORD ?? '';

test('capture key screens', async ({ page }, info) => {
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
  await page.waitForLoadState('networkidle');
  await shot('dashboard');

  const sections: [string, string, string][] = [
    ['/websites', 'websites', 'Websites'],
    ['/infrastructure/websites', 'manage-websites', 'Websites'],
    ['/clients', 'clients', 'Clients'],
    ['/sales', 'sales', 'Sales'],
    ['/sales?tab=receivables', 'sales-receivables', 'Sales'],
    ['/packages', 'packages', 'Packages'],
    ['/packages?tab=plans', 'packages-plans', 'Packages'],
    ['/marketing', 'marketing', 'Digital Marketing'],
    ['/training', 'training', 'Training'],
    ['/training?tab=catalog', 'training-catalog', 'Training'],
    ['/purchases', 'purchases', 'Expenses & Purchases'],
    ['/settings/company', 'settings', 'Settings'],
  ];
  for (const [path, name, heading] of sections) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await shot(name);
  }

  // A record page from each list.
  for (const [path, name] of [
    ['/marketing', 'marketing-contract'],
    ['/training?tab=batches', 'training-batch'],
    ['/packages', 'package-contract'],
    ['/infrastructure/websites', 'website'],
  ] as const) {
    await page.goto(path);
    const link = page.locator('tbody a').first();
    if (await link.isVisible()) {
      await link.click();
      await page.waitForLoadState('networkidle');
      await shot(name);
    }
  }
});
