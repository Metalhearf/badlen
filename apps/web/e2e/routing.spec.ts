/**
 * The router itself, rather than what any one screen renders.
 *
 * navigation.spec.ts clicks its way around the sidebar, which only ever
 * exercises in-app navigation from an already-booted router. The cases below
 * are the other half: entering by URL, reloading, walking the history, landing
 * on nothing. They are what a router swap breaks, and they were what nothing
 * covered when react-router-dom 7 became react-router 8.
 */
import { test, expect } from '@playwright/test';
import { loginDemo } from './helpers';

test.describe('routing', () => {
  test('deep link straight to an inner page', async ({ page }) => {
    await loginDemo(page);
    // Full page load, not a client-side click: the router has to resolve
    // /outils/:slug from the URL alone.
    await page.goto('/outils/interets-composes');
    await expect(page).toHaveURL('/outils/interets-composes');
    await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
    // useParams drove the tool selection.
    await expect(page.getByRole('heading', { name: /intérêts composés/i }).first()).toBeVisible();
  });

  test('browser reload on an inner page keeps the page', async ({ page }) => {
    await loginDemo(page);
    // Every held line at once, which is a tab of the wealth screen and no longer a page
    // of its own: the reload has to come back on that tab and not on the section's home.
    // The heading is the tab's, not the section's, each of the three cross-cutting
    // readings leads with its own, which is what says which one is on screen.
    await page.goto('/lignes');
    await expect(page.getByRole('heading', { name: 'Vos lignes', level: 1 })).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL('/lignes');
    await expect(page.getByRole('heading', { name: 'Vos lignes', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Vos lignes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  test('the back button walks the history back', async ({ page }) => {
    await loginDemo(page);
    await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
    await expect(page).toHaveURL('/patrimoine');
    await page.getByRole('link', { name: 'Budget' }).click();
    await expect(page).toHaveURL('/budget');
    await page.goBack();
    await expect(page).toHaveURL('/patrimoine');
    await page.goBack();
    await expect(page).toHaveURL('/');
    await page.goForward();
    await expect(page).toHaveURL('/patrimoine');
  });

  test('an unknown path renders the not-found page inside the shell', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/cette-page-nexiste-pas');
    await expect(page).toHaveURL('/cette-page-nexiste-pas');
    await expect(page.getByText('404')).toBeVisible();
    await expect(page.getByText('Page introuvable')).toBeVisible();
    // Still inside the authenticated shell, and its link back works.
    await expect(page.getByRole('link', { name: 'Synthèse', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Retour à la synthèse' }).click();
    await expect(page).toHaveURL('/');
  });

  /**
   * The pages of the wealth section sit at the root, and the section's home stays
   * /patrimoine. A category or a reading written under that home is an address nobody
   * links to, so it is the 404 page and not a redirect kept for a bookmark nobody
   * holds.
   */
  test('the wealth pages answer at the root', async ({ page }) => {
    // Four pages, one of them the ledger of every operation, which takes longer than the
    // default expectation to draw its first page of rows on a dev server.
    test.slow();
    await loginDemo(page);
    for (const address of ['/investissement', '/immobilier', '/lignes', '/operations']) {
      await page.goto(address);
      await expect(page).toHaveURL(address);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText('Page introuvable')).toHaveCount(0);
    }
  });

  test('what the wealth pages sat under is the not-found page', async ({ page }) => {
    await loginDemo(page);
    for (const address of ['/patrimoine/investissement', '/patrimoine/operations']) {
      await page.goto(address);
      await expect(page).toHaveURL(address);
      await expect(page.getByText('Page introuvable')).toBeVisible();
    }
  });

  test('the <Navigate> redirects still redirect', async ({ page }) => {
    await loginDemo(page);
    for (const [from, to] of [
      // The first tab of a category writes no segment of its own, so the long form of
      // that address is answered and rewritten onto the short one.
      ['/investissement/comptes', '/investissement'],
      // The real-estate category is addressed like the others, and its first tab writes
      // no segment either.
      ['/immobilier/biens', '/immobilier'],
      ['/outils', '/outils/simulateur-patrimoine'],
      // The mortgage calculator became two, one per half of the question it held behind
      // a chip, so its own address is now an alias rather than a calculator. It is in
      // bookmarks and in the documentation site, and the fallback it would otherwise
      // take lands on the wealth simulator, which has nothing to do with a loan.
      ['/outils/pret-immobilier', '/outils/mensualite-pret'],
      ['/apprendre/cours', '/apprendre'],
      // The categories page is a redirect: its donut is on the dashboard and its tree
      // and rules are a settings tab. There is no sidebar entry, so this address is
      // all that is left of it, and it is in bookmarks.
      ['/categories', '/reglages/categories'],
      // The syncs were a tab of the wealth screen before they moved into the settings.
      ['/synchronisations', '/reglages/synchronisations'],
    ] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    }
    // replace: true means the redirect leaves no history entry to go back to.
    await page.goBack();
    await expect(page).not.toHaveURL('/apprendre/cours');
  });

  /**
   * The cushion and the projects became one screen, so the cushion's own subpage is
   * gone. Its address is in bookmarks, and a bookmark that answers 404 is the only
   * thing this merge was not allowed to cost: it lands on the band it used to open.
   */
  test('the cushion subpage lands on the band that replaced it', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/objectifs/matelas');
    await expect(page).toHaveURL('/objectifs#matelas');
    await expect(page.locator('#matelas')).toBeVisible();
    await expect(page.getByText('Page introuvable')).toHaveCount(0);
  });

  test('each settings tab opens from its own address', async ({ page }) => {
    await loginDemo(page);
    // Typed in, not clicked: the tab has to come out of the path on a full page
    // load, the way a bookmark arrives.
    for (const [path, label] of [
      ['/reglages', 'Vous'],
      ['/reglages/apparence', 'Apparence'],
      ['/reglages/securite', 'Sécurité'],
      ['/reglages/synchronisations', 'Synchronisations'],
      ['/reglages/acces', 'Accès'],
      ['/reglages/donnees', 'Données'],
      ['/reglages/apropos', 'À propos'],
    ] as const) {
      await page.goto(path);
      await expect(page).toHaveURL(path);
      await expect(page.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true');
    }
  });

  test('the ?tab= links of the old layout still land somewhere', async ({ page }) => {
    await loginDemo(page);
    // Those URL are in bookmarks, ?tab=administration among them as the account
    // menu's own link. Every one of them reaches the tab that holds its content.
    for (const [from, to] of [
      ['/reglages?tab=profil', '/reglages'],
      ['/reglages?tab=compte', '/reglages'],
      ['/reglages?tab=cles', '/reglages/acces'],
      ['/reglages?tab=preferences', '/reglages/apparence'],
      ['/reglages?tab=securite', '/reglages/securite'],
      ['/reglages?tab=apropos', '/reglages/apropos'],
    ] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    }
    // replace: true, so the query string is not a history entry to fall back into.
    await page.goBack();
    await expect(page).not.toHaveURL(/\?tab=/);
  });

  test('useParams drives the course reader from the URL', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/apprendre');
    const firstCourse = page.getByRole('link', { name: /.+/ }).filter({ hasText: /./ });
    await expect(firstCourse.first()).toBeVisible();
    // Reach a chapter by URL, the way a bookmark would.
    await page.goto('/apprendre/concepts');
    await expect(page).toHaveURL('/apprendre/concepts');
    await page.goto('/apprendre/pyramide');
    await expect(page).toHaveURL('/apprendre/pyramide');
    await page.goBack();
    await expect(page).toHaveURL('/apprendre/concepts');
  });

  /**
   * The Glossary tab is gone and its sixty definitions are the vocabulary of the concept
   * cards. Its address is in bookmarks and in every cross reference shared before the
   * move, and half of those name a term in the query, so the redirect has to carry the
   * question and not only the page.
   */
  test('the old glossary address lands on the vocabulary, term and all', async ({ page }) => {
    await loginDemo(page);
    await page.goto('/apprendre/glossaire');
    await expect(page).toHaveURL('/apprendre/concepts');

    await page.goto('/apprendre/glossaire?terme=taux-de-retrait');
    await expect(page).toHaveURL('/apprendre/concepts?terme=taux-de-retrait');
    // The definition the query names, anchored on the id the term's slug gives it,
    // which is the same slug `?terme=` carries. Asking the page for that wording alone
    // named three elements: the entry itself and the two cross-reference chips that
    // point at it from other cards, since a chip wears the term it leads to. Those
    // chips are the point of the vocabulary being folded into the cards, so the
    // assertion is what narrows.
    const entry = page.locator('#taux-de-retrait');
    await expect(entry).toBeVisible();
    await expect(entry.locator('dt')).toHaveText('Taux de retrait');
  });

  /**
   * A category's own address is that category on its first tab.
   *
   * `/investissement/comptes` said the same thing twice, because the first
   * tab's slug is `comptes` and the address was built as category then tab. The
   * default tab writes no segment now. What is held here is the whole of the bargain:
   * the long form still works, only the short one is ever written, and neither the hop
   * between them nor the sidebar's own entry spends a history entry the back button then
   * has to walk through.
   */
  test('a category writes one address, and the long one still works', async ({ page }) => {
    await loginDemo(page);

    await page.goto('/patrimoine');
    // A category is reached by its name on the statement, and no longer by a rail of
    // tabs beside the panel.
    const category = page.getByRole('link', { name: 'Actions & fonds', exact: true });
    await expect(category).toHaveAttribute('href', '/investissement');
    await category.click();
    await expect(page).toHaveURL('/investissement');
    await expect(page.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeVisible();

    // A bookmark on the long form: same screen, canonical address.
    await page.goto('/investissement/comptes');
    await expect(page).toHaveURL('/investissement');
    await expect(page.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeVisible();

    // One tab lit and not two, though the first tab's address is a prefix of this one's.
    await page.getByRole('tab', { name: 'Mouvements' }).click();
    await expect(page).toHaveURL('/investissement/mouvements');
    await expect(page.getByRole('tab', { selected: true })).toHaveText(['Mouvements']);

    // And back, over the redirect: the long form left no entry of its own behind.
    await page.goBack();
    await expect(page).toHaveURL('/investissement');
  });

  test('an unauthenticated deep link is sent to the sign-in page', async ({ page }) => {
    await page.goto('/patrimoine');
    await expect(page).toHaveURL(/\/connexion/);
    await expect(page.locator('#identifier')).toBeVisible();
  });
});
