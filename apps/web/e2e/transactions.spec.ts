import { test, expect, type Page } from '@playwright/test';
import { fromLocale, hasDevCredentials, login, pagesFr } from './helpers';

/**
 * The three one-line gestures on the transactions page, driven through the real forms:
 * entering an operation, editing one, deleting one.
 *
 * Every anchor is a role plus an accessible name, or a field id, never a rendered
 * amount's wording. The labels carry a timestamp so a run never collides with a previous
 * one, and each test removes what it created, which is what makes the file rejouable on a
 * database that already holds real operations.
 *
 * They write, so they need real credentials: the demo account is read-only server-side
 * and would answer 403.
 */

/**
 * The ledger of every operation, which is a tab of the wealth screen and no longer a
 * page of its own: /transactions is not an address any more.
 */
async function openLedger(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
  await page.getByRole('tab', { name: 'Vos opérations', exact: true }).click();
  await expect(page).toHaveURL(/\/patrimoine\/operations$/);
}

/** The row of the operations table carrying that label. */
function row(page: Page, label: string) {
  return page.getByRole('row').filter({ hasText: label });
}

/** Open the entry form, fill it and save. `amount` is signed and `date` is FR-ordered
 * (JJ/MM/AAAA), both exactly as a reader types them. */
async function enterOperation(
  page: Page,
  { label, amount, date }: { label: string; amount: string; date: string },
): Promise<void> {
  await page
    .getByRole('button', { name: fromLocale(pagesFr, 'transactions.new'), exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: fromLocale(pagesFr, 'transactions.form.createTitle'),
  });
  await expect(dialog).toBeVisible();
  await dialog.locator('#tx-date').fill(date);
  await dialog.locator('#tx-amount').fill(amount);
  await dialog.locator('#tx-label').fill(label);
  await dialog.getByRole('button', { name: fromLocale(pagesFr, 'transactions.form.save') }).click();
  await expect(dialog).toBeHidden();
}

/** Delete an operation through its row action and the confirmation dialog. */
async function deleteOperation(page: Page, label: string): Promise<void> {
  // `.first()` on purpose: the two-identical-operations test has two rows answering to
  // the same name, and either one is the right one to remove.
  await row(page, label)
    .first()
    .getByRole('button', {
      name: fromLocale(pagesFr, 'transactions.deleteOf').replace('{{label}}', label),
    })
    .click();
  const dialog = page.getByRole('dialog', {
    name: fromLocale(pagesFr, 'transactions.deleteDialog.title'),
  });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('button', { name: fromLocale(pagesFr, 'transactions.deleteDialog.confirm') })
    .click();
  await expect(dialog).toBeHidden();
}

// Out of quarantine, 2026-09-07: all three were `test.fixme` under
// `QUARANTINE.ledgerMoved`, because each started by clicking a sidebar entry named
// Transactions and the sidebar carries none. The gestures were never shown to be broken
// -- nothing here reached them -- and they are not: the walk starts at the tab the
// ledger lives on now (`openLedger` above), and all three pass.
test.describe('saisir, modifier et supprimer une opération', () => {
  test.skip(!hasDevCredentials, 'set E2E_PASSWORD to run the write paths');

  test('une opération saisie à la main apparaît, puis disparaît quand on la supprime', async ({
    page,
  }) => {
    await login(page);
    await openLedger(page);
    const label = `E2E saisie ${Date.now()}`;

    await enterOperation(page, { label, amount: '-12.34', date: '20/07/2026' });

    // Centimes on purpose: the amount has to survive the trip through the Decimal
    // column and come back to the centime rather than rounded.
    await expect(row(page, label)).toBeVisible();
    await expect(row(page, label)).toContainText('12,34');

    await deleteOperation(page, label);
    await expect(row(page, label)).toHaveCount(0);
  });

  test('deux opérations identiques le même jour tiennent toutes les deux', async ({ page }) => {
    await login(page);
    await openLedger(page);
    const label = `E2E deux cafés ${Date.now()}`;

    await enterOperation(page, { label, amount: '-5.00', date: '21/07/2026' });
    await enterOperation(page, { label, amount: '-5.00', date: '21/07/2026' });

    // The pair the unique (accountId, dedupHash) index refuses on a content hash, and
    // the reason a hand-entered fingerprint hashes nothing.
    await expect(row(page, label)).toHaveCount(2);

    await deleteOperation(page, label);
    await deleteOperation(page, label);
    await expect(row(page, label)).toHaveCount(0);
  });

  test('tous les champs d une opération sont modifiables', async ({ page }) => {
    await login(page);
    await openLedger(page);
    const label = `E2E édition ${Date.now()}`;
    const renamed = `${label} corrigée`;

    await enterOperation(page, { label, amount: '-20.00', date: '22/07/2026' });

    await row(page, label)
      .getByRole('button', {
        name: fromLocale(pagesFr, 'transactions.editOf').replace('{{label}}', label),
      })
      .click();
    const dialog = page.getByRole('dialog', {
      name: fromLocale(pagesFr, 'transactions.form.editTitle'),
    });
    await expect(dialog).toBeVisible();
    await dialog.locator('#tx-date').fill('19/07/2026');
    await dialog.locator('#tx-amount').fill('-21.50');
    await dialog.locator('#tx-label').fill(renamed);
    await dialog.locator('#tx-fee').fill('1.25');
    await dialog
      .getByRole('button', { name: fromLocale(pagesFr, 'transactions.form.save') })
      .click();
    await expect(dialog).toBeHidden();

    const edited = row(page, renamed);
    await expect(edited).toBeVisible();
    await expect(edited).toContainText('21,50');
    // The date as the ledger writes it, which is `formatDate` and not the ISO form the
    // field was filled with. This assertion asked for `2026-07-19` and had done since the
    // page that rendered dates that way; the table has printed the reader's own format
    // for longer than that, and the three tests of this file all failed one line earlier
    // -- on a sidebar entry that no longer exists -- so nothing ever reached it.
    await expect(edited).toContainText('19 juil. 2026');
    await expect(edited).toContainText('1,25');

    await deleteOperation(page, renamed);
    await expect(edited).toHaveCount(0);
  });
});
