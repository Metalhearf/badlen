import { test, expect, type Locator, type Page } from '@playwright/test';
import { accountCategoryOf, categoryLabel } from '@badlen/shared';
import { commonFr, fromLocale, hasDevCredentials, login, wealthFr } from './helpers';

/**
 * Money journeys: an amount is entered through the real forms, then every total
 * that claims to sum it is read back off the screen.
 *
 * Each test reads its totals *before* it writes anything and asserts a delta, so
 * it does not care what the account already holds and stays true whatever else
 * the dev database contains. Each one also deletes what it created and checks the
 * totals back to their starting value, which is what lets it run again on the
 * same database.
 *
 * They write, so they need real credentials: the demo account is read-only
 * server-side and would answer 403.
 */

/**
 * A euro amount as the app renders it ("1 234,56 €"), read back as a number.
 * French groups thousands with a narrow no-break space and separates decimals
 * with a comma, so only the digits, the sign and that comma carry meaning.
 *
 * The first amount of the text rather than the whole of it: the headline block holds
 * the figure twice, once for the eye and once for the control that masks it, and
 * stripping the whole string down to its digits welds the two into one number that
 * matches nothing.
 */
function parseEur(text: string): number {
  const first = text.match(/-?\d[\d\s\u202f\u00a0]*(?:,\d+)?/);
  return first ? Number(first[0].replace(/[^\d,-]/g, '').replace(',', '.')) : NaN;
}

/**
 * The Synthèse headline, the big figure under the gross/net picker.
 *
 * The picker is a button carrying the mode's own label, so the headline is the
 * first paragraph after the row that holds it: no class of its own is involved,
 * and the same locator serves both modes by asking for the label of the one
 * currently selected.
 */
function headline(page: Page, mode: 'net' | 'gross'): Locator {
  return page
    .getByRole('button', { name: wealthFr.netWorth[mode], exact: true })
    .locator('xpath=../../following-sibling::p[1]');
}

/**
 * Switch the headline between net worth and gross wealth.
 *
 * The entries of the list are asked for by the role they carry and not by the tag they
 * are made of. They are `<button>` elements, and `role="option"` overrides that: a
 * listbox owns options, so a query for a button inside it matches nothing at all. See
 * the `Select` docblock in `components/ui.tsx` for why the role is there.
 */
async function switchMode(page: Page, from: 'net' | 'gross', to: 'net' | 'gross'): Promise<void> {
  await page.getByRole('button', { name: wealthFr.netWorth[from], exact: true }).click();
  await page.getByRole('listbox').getByRole('option', { name: wealthFr.netWorth[to] }).click();
  await expect(headline(page, to)).toBeVisible();
}

/**
 * The category an account of that type is filed under, named the way the screen
 * names it. Read from the shared tables rather than spelled out here, for the same
 * reason the locale strings are: a category renamed moves this with it.
 */
function categoryOf(type: string): string {
  return categoryLabel(accountCategoryOf({ type }), 'fr');
}

/** The row of one account, inside the category the accounts screen files it under. */
async function openAccountRow(page: Page, type: string, name: string): Promise<Locator> {
  // One click and not two: the categories hang off the wealth entry in the sidebar, so
  // the category is reached directly instead of through the screen that used to list it.
  await page.getByRole('link', { name: categoryOf(type), exact: true }).click();
  return page.getByRole('row').filter({ hasText: name });
}

/**
 * Assert a rendered amount to the centime, retrying while it settles: coming back
 * to a page shows the cached figure first and repaints when the refetch lands, so
 * a single read would be asserting the value from before the write.
 */
async function expectEur(where: Locator, expected: number): Promise<void> {
  await expect
    .poll(async () => parseEur((await where.textContent()) ?? ''), { timeout: 10_000 })
    .toBeCloseTo(expected, 2);
}

/** Open Synthèse and assert both headline figures. Leaves the picker on net. */
async function expectHeadlines(page: Page, net: number, gross: number): Promise<void> {
  await page.getByRole('link', { name: 'Synthèse' }).click();
  await expectEur(headline(page, 'net'), net);
  await switchMode(page, 'net', 'gross');
  await expectEur(headline(page, 'gross'), gross);
  await switchMode(page, 'gross', 'net');
}

/** The starting figures, read once before the test writes anything. */
async function readHeadlines(page: Page): Promise<{ net: number; gross: number }> {
  await page.getByRole('link', { name: 'Synthèse' }).click();
  await expect(headline(page, 'net')).toBeVisible();
  const net = parseEur((await headline(page, 'net').textContent()) ?? '');
  await switchMode(page, 'net', 'gross');
  const gross = parseEur((await headline(page, 'gross').textContent()) ?? '');
  await switchMode(page, 'gross', 'net');
  return { net, gross };
}

/**
 * Walk the add hub the way a user does and fill the manual-account form.
 *
 * The way in is on the accounts screen and not in the sidebar, so the walk
 * goes through Comptes first. Which label it finds there depends on what the
 * database already holds: the header action on an account that owns something, the
 * empty state's own button on one that owns nothing. Both open the same hub, and a
 * spec that must run on either has to accept either.
 *
 * The hub is waited for by its own heading before its tiles are asked for, and that
 * wait is the whole of what makes this walk true. A category card on the accounts
 * screen is a link whose name opens with the category's own name, so during the step
 * of the transition where the address has changed and the screen has not, a tile
 * asked for by name matches the card of the category the reader is leaving, and the
 * walk lands on the account list instead of on the form. It happens on exactly the
 * categories the account already holds something under, which is why one of these two
 * journeys met it and the other never did.
 */
async function addManualAccount(
  page: Page,
  tile: string,
  name: string,
  balance: string,
): Promise<void> {
  // The wealth entry, which is what the sidebar carries: the three it replaced --
  // Comptes, Positions, Immobilier -- are a screen, two of its tabs and one of its
  // categories now.
  await page
    .getByRole('link', { name: fromLocale(commonFr, 'nav.section.wealth'), exact: true })
    .click();
  await page
    .getByRole('link', { name: wealthFr.accounts.complete, exact: true })
    .or(page.getByRole('link', { name: wealthFr.accounts.blank.action, exact: true }))
    .click();
  await expect(page.getByRole('heading', { name: wealthFr.add.title })).toBeVisible();
  // Scoped to the page: a tile of this hub and a category entry of the sidebar carry the
  // same name, the categories hanging off the wealth entry since 2026-09-06.
  await page
    .getByRole('main')
    .getByRole('link', { name: fromLocale(wealthFr.add.tiles, tile).title })
    .click();
  await page.locator('#m-name').fill(name);
  await page.locator('#m-bal').fill(balance);
  await page.getByRole('button', { name: wealthFr.addManual.submit, exact: true }).click();
}

/**
 * Remove the account the test created, through the screen rather than through the API:
 * a journey that cleaned up behind the reader's back would leave the gesture the reader
 * actually has untested, and this file is about what the totals do when somebody acts.
 */
async function deleteAccount(page: Page, type: string, name: string): Promise<void> {
  const row = await openAccountRow(page, type, name);
  await row.getByRole('link').first().click();
  // The danger zone is at the end of the account's Réglages tab, not at mid-page under
  // its figures: all three gestures act on the envelope rather than on the money in it.
  await page
    .getByRole('tab', { name: fromLocale(wealthFr.accounts.tab, 'settings'), exact: true })
    .click();
  const manage = wealthFr.accounts.manage;
  await page.getByRole('button', { name: manage.delete, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(name);
  await dialog.getByRole('button', { name: manage.delete, exact: true }).click();
  await expect(page.getByText(name)).toHaveCount(0);
}

/** The Valeur column of the assets table, fourth of name/type/share/value. */
function rowValue(row: Locator): Locator {
  return row.getByRole('cell').nth(3);
}

test.describe('les totaux suivent ce qui est saisi', () => {
  test.skip(!hasDevCredentials, 'set E2E_PASSWORD to run the write paths');

  test('un compte courant crédité augmente le total du patrimoine et la synthèse', async ({
    page,
  }) => {
    await login(page);
    const before = await readHeadlines(page);
    // Cents on purpose: the amount has to survive the trip through the API's
    // decimal columns and come back centime for centime, not rounded to the euro.
    const AMOUNT = 1234.56;
    const name = `E2E solde ${Date.now()}`;

    await addManualAccount(page, 'checking', name, String(AMOUNT));

    // The account carries exactly what was typed, where the screen files it.
    const row = await openAccountRow(page, 'checking', name);
    await expect(row).toBeVisible();
    await expectEur(rowValue(row), AMOUNT);
    // Cash is an asset, so both headline figures move by the same amount.
    await expectHeadlines(page, before.net + AMOUNT, before.gross + AMOUNT);

    // Deleting it puts every total back where it started.
    await deleteAccount(page, 'checking', name);
    await expectHeadlines(page, before.net, before.gross);
  });

  test('un emprunt saisi retranche du patrimoine net sans toucher au brut', async ({ page }) => {
    await login(page);
    const before = await readHeadlines(page);
    // A loan is entered as a positive outstanding balance and has to read as a
    // debt: net worth falls by it while gross wealth, which counts assets only,
    // does not move at all.
    const DEBT = 987.65;
    const name = `E2E emprunt ${Date.now()}`;

    await addManualAccount(page, 'loan', name, String(DEBT));

    const row = await openAccountRow(page, 'loan', name);
    await expect(row).toBeVisible();
    await expectEur(rowValue(row), -DEBT);
    await expectHeadlines(page, before.net - DEBT, before.gross);

    await deleteAccount(page, 'loan', name);
    await expectHeadlines(page, before.net, before.gross);
  });
});
