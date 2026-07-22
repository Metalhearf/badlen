import { test, expect } from '@playwright/test';
import { DEV_USER, login } from './helpers';

test.describe('authentication', () => {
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
    await login(page);
    await expect(page).toHaveURL('http://localhost:5173/');
    // The net-worth headline card is the anchor of the Synthèse page.
    await expect(page.getByText('Patrimoine net').first()).toBeVisible();
  });

  test('logs out back to the sign-in page', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: DEV_USER.identifier }).click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/connexion/);
    await expect(page.locator('#identifier')).toBeVisible();
  });
});
