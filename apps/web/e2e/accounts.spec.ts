import { test, expect } from '@playwright/test';
import { hasDevCredentials, login } from './helpers';

/**
 * Opening an account, end to end, and finding it where the reader would look.
 *
 * Self-cleaning: it adds a uniquely-named manual account, reads it back off the
 * accounts screen, then removes it, so it leaves the dev data as it found it. A
 * unique name avoids clashing with existing accounts. The demo account is
 * read-only server-side, so this one needs real credentials.
 *
 * The removal is a DELETE and not a click, and that is a statement about the
 * interface rather than a shortcut: the accounts screen offers no gesture to
 * delete an account since the table that carried one was replaced. The route is
 * still there, which is exactly what this line proves.
 */
test('opens a manual account, finds it under its category, then removes it', async ({ page }) => {
  test.skip(!hasDevCredentials, 'set E2E_PASSWORD to run the write path');
  await login(page);
  const name = `E2E compte ${Date.now()}`;

  // Through the add hub: an account is a container, so it lives in section 1.
  await page.goto('/ajouter/courant');
  await page.locator('#m-name').fill(name);
  await page.locator('#m-bal').fill('4242');
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();

  // Its category, on the accounts screen, then the account inside it.
  await page.getByRole('link', { name: 'Comptes', exact: true }).click();
  await expect(page).toHaveURL('/comptes');
  await page.getByRole('link', { name: /Comptes courants/ }).click();
  const row = page.getByRole('link', { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: name })).toContainText('4 242,00');

  const href = (await row.getAttribute('href')) ?? '';
  const id = href.split('/compte/')[1]?.split('/')[0] ?? '';
  expect(id).not.toBe('');
  const removed = await page.request.delete(`/api/accounts/${id}`);
  expect(removed.ok()).toBe(true);

  await page.reload();
  await expect(page.getByText(name)).toHaveCount(0);
});
