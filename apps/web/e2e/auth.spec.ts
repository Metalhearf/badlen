import { test, expect } from '@playwright/test';
import { DEV_USER, hasDevCredentials, login, loginDemo } from './helpers';

test.describe('authentication', () => {
  test('signs in as the read-only demo account', async ({ page }) => {
    await loginDemo(page);
    await expect(page).toHaveURL('http://localhost:5173/');
    await expect(page.getByText('Version de démonstration').first()).toBeVisible();
  });

  test('rejects invalid credentials and stays on the sign-in page', async ({ page }) => {
    await page.goto('/connexion');
    await page.locator('#identifier').fill(DEV_USER.identifier);
    await page.locator('#password').fill('wrong-password');
    await page.locator('button[type=submit]').click();
    // An error is shown and we are not let into the app.
    await expect(page.locator('.text-negative').first()).toBeVisible();
    await expect(page).toHaveURL(/\/connexion/);
  });

  test('logs in with valid credentials and lands on the overview', async ({ page }) => {
    test.skip(!hasDevCredentials, 'set E2E_PASSWORD to test password sign-in');
    await login(page);
    await expect(page).toHaveURL('http://localhost:5173/');
    // The net-worth headline card is the anchor of the Synthèse page.
    await expect(page.getByText('Patrimoine net').first()).toBeVisible();
  });

  // Signing out does not depend on how you signed in, so the demo does the job.
  test('logs out back to the sign-in page', async ({ page }) => {
    await loginDemo(page);
    await page.getByRole('button', { name: 'demo' }).click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/connexion/);
    await expect(page.locator('#identifier')).toBeVisible();
  });
});
