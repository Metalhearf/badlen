import { test, expect } from '@playwright/test';
import { hasDevCredentials, login } from './helpers';

// Exercises the account write paths (create + delete) end to end. Self-cleaning:
// it adds a uniquely-named manual account then removes it, so it leaves the dev
// data as it found it. A unique name avoids clashing with existing accounts.
// The demo account is read-only server-side, so this one needs real credentials.
test('adds a manual account then deletes it', async ({ page }) => {
  test.skip(!hasDevCredentials, 'set E2E_PASSWORD to run the write path');
  await login(page);
  const name = `E2E compte ${Date.now()}`;

  // Login lands on the overview; the accounts table lives on Patrimoine.
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vos comptes' })).toBeVisible();

  // Go through the add hub: an account is a container, so it lives in section 1.
  await page.getByRole('link', { name: 'Ajouter un compte ou une ligne' }).click();
  await page.getByRole('link', { name: 'Comptes courants' }).click();
  await page.locator('#m-name').fill(name);
  await page.locator('#m-bal').fill('4242');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();

  // The new account shows up in the table.
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await expect(row).toContainText('4 242,00');

  // Delete it and confirm in the dialog (the dialog button has visible text,
  // the row action is an icon button with an aria-label).
  await row.getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('heading', { name: 'Supprimer ce compte ?' })).toBeVisible();
  await page.locator('button', { hasText: 'Supprimer' }).click();

  await expect(page.getByText(name)).toHaveCount(0);
});
