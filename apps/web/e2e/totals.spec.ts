import { test, expect, type Locator, type Page } from '@playwright/test';
import { accountCategoryOf, categoryLabel } from '@badlen/shared';
import { commonFr, fromLocale, hasDevCredentials, login, wealthFr } from './helpers';

/**
 * Money journeys: an amount is entered through the real forms, then every total claiming
 * to sum it is read back. Each test asserts a delta against figures read first, and
 * deletes what it created, so it runs on any database, again. They write, so they run on
 * real credentials and leave the demo account the reading suites count on untouched.
 */

/**
 * A euro amount as rendered ("1 234,56 €"), read back as a number: the first amount only,
 * since the headline holds the figure twice (for the eye and for the mask control).
 */
function parseEur(text: string): number {
  const first = text.match(/-?\d[\d\s\u202f\u00a0]*(?:,\d+)?/);
  return first ? Number(first[0].replace(/[^\d,-]/g, '').replace(',', '.')) : NaN;
}

/** The gross/net picker, named by the selected mode's label and what the curve shows. */
function picker(page: Page, mode: 'net' | 'gross'): Locator {
  return page.getByRole('button', { name: new RegExp(`^${wealthFr.netWorth[mode]}, `) });
}

/** The Synthèse headline: the first paragraph after the row holding the picker. */
function headline(page: Page, mode: 'net' | 'gross'): Locator {
  return picker(page, mode).locator('xpath=../../following-sibling::p[1]');
}

/**
 * Switch the headline between net worth and gross wealth. Asked for as options: the
 * `role="option"` on their `<button>` hides them from a button query (see `Select` in
 * `components/ui.tsx`).
 */
async function switchMode(page: Page, from: 'net' | 'gross', to: 'net' | 'gross'): Promise<void> {
  await picker(page, from).click();
  await page.getByRole('listbox').getByRole('option', { name: wealthFr.netWorth[to] }).click();
  await expect(headline(page, to)).toBeVisible();
}

/** The category an account of that type is filed under, named from the shared tables. */
function categoryOf(type: string): string {
  return categoryLabel(accountCategoryOf({ type }), 'fr');
}

/** The row of one account, inside the category the accounts screen files it under. */
async function openAccountRow(page: Page, type: string, name: string): Promise<Locator> {
  // The categories are links on the wealth screen.
  await page.getByRole('link', { name: fromLocale(commonFr, 'nav.accounts'), exact: true }).click();
  await page.getByRole('link', { name: categoryOf(type), exact: true }).click();
  return page.getByRole('row').filter({ hasText: name });
}

/**
 * Assert a rendered amount to the centime, retrying: a page shows its cached figure first
 * and repaints when the refetch lands.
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
 * Walk the add hub as a user does and fill the manual-account form. The way in is the
 * accounts screen's header action, or its empty state's button on an empty account.
 *
 * The hub's heading is waited for before its tiles: mid-transition, a tile asked for by
 * name matched the category card of the screen being left, on categories already holding
 * something.
 */
async function addManualAccount(
  page: Page,
  tile: string,
  name: string,
  balance: string,
): Promise<void> {
  await page.getByRole('link', { name: fromLocale(commonFr, 'nav.accounts'), exact: true }).click();
  await page
    .getByRole('link', { name: wealthFr.accounts.complete, exact: true })
    .or(page.getByRole('link', { name: wealthFr.accounts.blank.action, exact: true }))
    .click();
  await expect(page.getByRole('heading', { name: wealthFr.add.title })).toBeVisible();
  // Scoped to the page: a hub tile and a statement family share a name.
  await page
    .getByRole('main')
    .getByRole('link', { name: fromLocale(wealthFr.add.tiles, tile).title })
    .click();
  await page.locator('#m-name').fill(name);
  await page.locator('#m-bal').fill(balance);
  await page.getByRole('button', { name: wealthFr.addManual.submit, exact: true }).click();
}

/** Remove the account through the screen, so the gesture the reader has is tested too. */
async function deleteAccount(page: Page, type: string, name: string): Promise<void> {
  const row = await openAccountRow(page, type, name);
  await row.getByRole('link').first().click();
  // The danger zone is at the end of the account's Réglages tab.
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

test.describe('the totals follow what is typed in', () => {
  test.skip(!hasDevCredentials, 'set E2E_PASSWORD to run the write paths');

  test('a credited current account raises the wealth total and the overview', async ({ page }) => {
    await login(page);
    const before = await readHeadlines(page);
    // Cents on purpose: they must survive the API's decimal columns.
    const AMOUNT = 1234.56;
    const name = `E2E solde ${Date.now()}`;

    await addManualAccount(page, 'checking', name, String(AMOUNT));

    const row = await openAccountRow(page, 'checking', name);
    await expect(row).toBeVisible();
    await expectEur(rowValue(row), AMOUNT);
    // Cash is an asset: both headline figures move.
    await expectHeadlines(page, before.net + AMOUNT, before.gross + AMOUNT);

    await deleteAccount(page, 'checking', name);
    await expectHeadlines(page, before.net, before.gross);
  });

  test('a loan subtracts from net wealth and leaves gross alone', async ({ page }) => {
    await login(page);
    const before = await readHeadlines(page);
    // Entered as a positive balance, read as a debt: net falls, gross does not move.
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
