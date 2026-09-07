import { test, expect } from '@playwright/test';
import { hasDevCredentials, login, wealthFr } from './helpers';

/**
 * The whole life of an account through the interface: opened, found where the reader
 * would look, closed, reopened, and deleted.
 *
 * Self-cleaning by construction, since deleting it is the last thing asserted: it adds
 * a uniquely-named manual account and ends with it gone, so it leaves the dev data as
 * it found it and can run again on the same database. A unique name avoids clashing
 * with existing accounts. The demo account is read-only server-side, so this one needs
 * real credentials.
 *
 * Every step is a click and none is a request: what is being proved is that the screen
 * can do these things, which is exactly what a call to the API would not prove.
 */
// Out of quarantine, 2026-09-07: it was `test.fixme` under `QUARANTINE.categoryAddress`
// because its last assertion waited for `/comptes/courant/comptes`, an address the screen
// had stopped writing. It waits for the category's own address now.
test('opens an account, archives it, reopens it, then deletes it', async ({ page }) => {
  test.skip(!hasDevCredentials, 'set E2E_PASSWORD to run the write path');
  await login(page);
  const name = `E2E compte ${Date.now()}`;
  const manage = wealthFr.accounts.manage;

  // Through the add hub: an account is a container, so it lives in section 1.
  await page.goto('/ajouter/courant');
  await page.locator('#m-name').fill(name);
  await page.locator('#m-bal').fill('4242');
  await page.getByRole('button', { name: wealthFr.addManual.submit, exact: true }).click();

  // Its category, in the sidebar under Patrimoine, then the account inside it.
  await page.getByRole('link', { name: 'Comptes courants', exact: true }).click();
  await expect(page).toHaveURL('/patrimoine/courant');
  const row = page.getByRole('link', { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: name })).toContainText('4 242,00');

  await row.click();
  await expect(page).toHaveURL(/\/patrimoine\/courant\/compte\/[^/]+\/details$/);

  // The three gestures on the envelope itself are on its Réglages tab, at the end, and
  // not at mid-page under the figures: a danger zone reads as the end of a screen.
  await page.getByRole('tab', { name: 'Réglages', exact: true }).click();
  await expect(page).toHaveURL(/\/patrimoine\/courant\/compte\/[^/]+\/reglages$/);

  // Closed, and the button says so by offering the other direction.
  await page.getByRole('button', { name: manage.archive, exact: true }).click();
  await expect(page.getByRole('button', { name: manage.unarchive, exact: true })).toBeVisible();
  await page.getByRole('button', { name: manage.unarchive, exact: true }).click();
  await expect(page.getByRole('button', { name: manage.archive, exact: true })).toBeVisible();

  // Deleting asks first, and names the account it is about.
  await page.getByRole('button', { name: manage.delete, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(name);
  await expect(dialog).toContainText(manage.deleteBody);
  await dialog.getByRole('button', { name: manage.delete, exact: true }).click();

  // The account is gone, and the screen has sent the reader back up to the category
  // rather than left them on the page of something that no longer exists.
  await expect(page).toHaveURL(/\/patrimoine\/courant$/);
  await expect(page.getByText(name)).toHaveCount(0);
});
