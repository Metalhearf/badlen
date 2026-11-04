import { test, expect } from '@playwright/test';
import { commonFr, fromLocale, hasDevCredentials, login, loginDemo, settingsFr } from './helpers';

// What the top bar calls the seeded account: its first name, not its login.
const DEMO_FIRST_NAME = 'Bill';

test.describe('authentication', () => {
  test('signs in as the demo account', async ({ page }) => {
    await loginDemo(page);
    await expect(page).toHaveURL('/');
    // The demo marker is a chip beside the name in the top bar's account button.
    await expect(
      page
        .getByRole('button', { name: DEMO_FIRST_NAME })
        .first()
        .getByText('Démo', { exact: true }),
    ).toBeVisible();
  });

  test('rejects invalid credentials and stays on the sign-in page', async ({ page }) => {
    await page.goto('/connexion');
    // A made-up login: both fields are `required`, so an empty one never reaches the API.
    await page.locator('#identifier').fill('nobody-e2e');
    await page.locator('#password').fill('wrong-password');
    await page.locator('button[type=submit]').click();
    await expect(page.locator('.text-negative').first()).toBeVisible();
    await expect(page).toHaveURL(/\/connexion/);
  });

  test('logs in with valid credentials and lands on the overview', async ({ page }) => {
    test.skip(!hasDevCredentials, 'set E2E_PASSWORD to test password sign-in');
    await login(page);
    await expect(page).toHaveURL('/');
    await expect(page.getByText('Patrimoine net').first()).toBeVisible();
  });

  /**
   * The demonstration's name, password and sessions sit behind `DemoLock`. Walked here:
   * the lock is a sentence beside the control; the control is still drawn with its seeded name; and
   * the veil is `inert`, which jsdom does not implement, so only a real browser tells a
   * veiled form from a blurred picture of one.
   *
   * Scoped to the card: `/reglages` carries two "Enregistrer" buttons.
   */
  test('veils the demonstration account name, and says why', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/reglages');
    // `Card` has no role, so its heading names it.
    const profile = page
      .getByRole('heading', { name: fromLocale(settingsFr, 'profile.title') })
      .locator('xpath=..');

    const note = fromLocale(commonFr, 'demoLock.note');
    // The card holds three locks; the innermost block holding both the name and a note is the name's.
    const nameLock = profile
      .locator('div', { has: page.locator('#p-username') })
      .filter({ hasText: note })
      .last();
    await expect(nameLock.getByText(note)).toBeVisible();
    // Still drawn, with the seeded name. The save button proves nothing: it is disabled
    // on any pristine form.
    await expect(profile.locator('#p-username')).toHaveValue('demo');
    // `inert` refuses even a handed focus, which `pointer-events-none` does not.
    await profile.locator('#p-username').focus();
    await expect(profile.locator('#p-username')).not.toBeFocused();

    // The bar still names the account it seeded, by its first name.
    await expect(page.getByRole('button', { name: DEMO_FIRST_NAME }).first()).toBeVisible();

    await page.getByRole('button', { name: DEMO_FIRST_NAME }).click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/connexion/);
  });

  // Signing out does not depend on how you signed in, so the demo does the job.
  test('logs out back to the sign-in page', async ({ page }) => {
    await loginDemo(page);
    await page.getByRole('button', { name: DEMO_FIRST_NAME }).click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/connexion/);
    await expect(page.locator('#identifier')).toBeVisible();
  });
});
