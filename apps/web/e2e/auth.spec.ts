import { test, expect } from '@playwright/test';
import { DEV_USER, hasDevCredentials, login, loginDemo, settingsFr } from './helpers';

test.describe('authentication', () => {
  test('signs in as the read-only demo account', async ({ page }) => {
    await loginDemo(page);
    await expect(page).toHaveURL('/');
    // The demo marker is a chip right-aligned in the account footer, left of the caret.
    await expect(
      page.getByRole('button', { name: 'demo' }).first().getByText('Démo', { exact: true }),
    ).toBeVisible();
  });

  test('rejects invalid credentials and stays on the sign-in page', async ({ page }) => {
    await page.goto('/connexion');
    // A made-up login, so the test needs no credentials of its own. Both fields
    // are `required`, so leaving the identifier empty would block the submit in
    // the browser and never reach the API.
    await page.locator('#identifier').fill('nobody-e2e');
    await page.locator('#password').fill('wrong-password');
    await page.locator('button[type=submit]').click();
    // An error is shown and we are not let into the app.
    await expect(page.locator('.text-negative').first()).toBeVisible();
    await expect(page).toHaveURL(/\/connexion/);
  });

  test('logs in with valid credentials and lands on the overview', async ({ page }) => {
    test.skip(!hasDevCredentials, 'set E2E_PASSWORD to test password sign-in');
    await login(page);
    await expect(page).toHaveURL('/');
    // The net-worth headline card is the anchor of the Synthèse page.
    await expect(page.getByText('Patrimoine net').first()).toBeVisible();
  });

  /**
   * The demonstration is shared, and everything the account could offer to change is a
   * `/auth/` path away: its name, its password (which the sign-in screen prints), its
   * sessions, its second factor. Any of them locks the demonstration for every visitor
   * after you, so the server refuses all of it.
   *
   * What is walked here is the half no unit test can see: that the refusal reaches
   * the screen as a sentence a visitor can read, and that signing out, the one thing
   * the demonstration may still do, still works right after it.
   */
  test('refuses to rename the shared demonstration account, and says why', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/reglages');
    await page.locator('#p-username').fill('pirate');
    await page.getByRole('button', { name: settingsFr['profile.save'] }).click();

    await expect(page.getByRole('alert').filter({ hasText: 'lecture seule' })).toBeVisible();
    // And the name really is untouched: the footer still names the account it seeded.
    await expect(page.getByRole('button', { name: 'demo' }).first()).toBeVisible();

    await page.getByRole('button', { name: 'demo' }).click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/connexion/);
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
