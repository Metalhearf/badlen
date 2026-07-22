import { expect, type Page } from '@playwright/test';

// The seeded dev account. E2E flows here are read-only (no mutations), so using
// it is safe and deterministic.
export const DEV_USER = { identifier: '', password: '' };

/** Log in through the sign-in form and wait for the app shell to render. */
export async function login(page: Page): Promise<void> {
  await page.goto('/connexion');
  await page.locator('#identifier').fill(DEV_USER.identifier);
  await page.locator('#password').fill(DEV_USER.password);
  await page.locator('button[type=submit]').click();
  // The sidebar navigation only exists once authenticated.
  await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
}
