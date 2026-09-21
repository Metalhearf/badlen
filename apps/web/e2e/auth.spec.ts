import { test, expect } from '@playwright/test';
import { commonFr, fromLocale, hasDevCredentials, login, loginDemo, settingsFr } from './helpers';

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
   * The screen says so before the server has to. `DemoLock` veils the controls and marks
   * them locked, so the name is no longer typed and refused: it cannot be typed at all.
   * Three things are walked here. That the refusal reaches the screen as a sentence a
   * visitor can read, beside the control it refuses rather than in a banner four screens
   * above it. That the control is still drawn and still carries the name the account was
   * seeded with, rather than taken off the screen. And that the veil is true rather than
   * drawn: `inert` is what takes the field out of reach, and jsdom implements the
   * attribute as a no-op, so only a real browser can tell a veiled form from a blurred
   * picture of one, which is why that last one exists nowhere but here.
   *
   * Every locator is scoped to the card. `/reglages` carries two "Enregistrer" buttons,
   * one per card of the tab, and asking the page for a button by that name is asking for
   * both.
   */
  test('refuses to rename the shared demonstration account, and says why', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/reglages');
    // The card that holds the account's name, taken by its own heading: `Card` is a
    // plain box with no role of its own, so the heading is what names it on screen.
    const profile = page
      .getByRole('heading', { name: fromLocale(settingsFr, 'profile.title') })
      .locator('xpath=..');

    // The refusal, in words, on the card whose controls it refuses.
    await expect(profile.getByText(fromLocale(commonFr, 'demoLock.note'))).toBeVisible();
    // The control is still drawn rather than taken away -- a settings screen with its
    // controls removed is an argument against installing the thing -- and it still
    // carries the name the demonstration was seeded with. Nothing is asserted about the
    // save button: it is disabled on a pristine form for any account, demonstration or
    // not, so it would pass with the veil taken away and prove nothing.
    await expect(profile.locator('#p-username')).toHaveValue('demo');
    // And the field refuses the focus even when it is handed to it outright, which is
    // what an `inert` subtree does and a `pointer-events-none` class does not.
    await profile.locator('#p-username').focus();
    await expect(profile.locator('#p-username')).not.toBeFocused();

    // The name really is untouched: the footer still names the account it seeded.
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
