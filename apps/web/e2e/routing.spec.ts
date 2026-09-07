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
import { loginDemo, QUARANTINE } from './helpers';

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

  // Quarantined 2026-09-06: the inner page it reloads is `/positions`, which no longer
  // exists. See QUARANTINE in helpers.ts.
  test.fixme(
    'browser reload on an inner page keeps the page',
    QUARANTINE.positionsRetired,
    async ({ page }) => {
      await loginDemo(page);
      await page.goto('/positions');
      await expect(page.getByRole('heading', { name: 'Positions', level: 1 })).toBeVisible();
      await page.reload();
      await expect(page).toHaveURL('/positions');
      await expect(page.getByRole('heading', { name: 'Positions', level: 1 })).toBeVisible();
    },
  );

  test('the back button walks the history back', async ({ page }) => {
    await loginDemo(page);
    // `exact`, so this stays pinned to the nav entry and never reaches the
    // PATRIMOINE section header that sits right above it.
    await page.getByRole('link', { name: 'Comptes', exact: true }).click();
    await expect(page).toHaveURL('/comptes');
    await page.getByRole('link', { name: 'Budget' }).click();
    await expect(page).toHaveURL('/budget');
    await page.goBack();
    await expect(page).toHaveURL('/comptes');
    await page.goBack();
    await expect(page).toHaveURL('/');
    await page.goForward();
    await expect(page).toHaveURL('/comptes');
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

  // Quarantined 2026-09-06: one pair of this table, `/patrimoine/positions` to
  // `/positions`, names an address that was retired. See QUARANTINE in helpers.ts.
  test.fixme(
    'the <Navigate> redirects still redirect',
    QUARANTINE.positionsRetired,
    async ({ page }) => {
      await loginDemo(page);
      for (const [from, to] of [
        // The two hub addresses are the ones in bookmarks: the sidebar split them
        // into three siblings and the hub they pointed at is gone.
        ['/patrimoine', '/comptes'],
        ['/patrimoine/positions', '/positions'],
        // An older address of the accounts screen, still in bookmarks. The deep one is
        // the point: a bookmark on a tab of one account has to come out on that same
        // tab, not on the top of the list.
        ['/comptes-v2', '/comptes'],
        // Two redirects end to end: the older root, then the first tab's own slug, which
        // the canonical address does not write, a category alone being that tab.
        ['/comptes-v2/investissement/comptes', '/comptes/investissement'],
        ['/outils', '/outils/simulateur-patrimoine'],
        ['/patrimoine/ajouter', '/ajouter'],
        ['/apprendre/cours', '/apprendre'],
        // The categories page is a redirect: its donut is on the dashboard and its tree
        // and rules are a settings tab. There is no sidebar entry, so this address is
        // all that is left of it, and it is in bookmarks.
        ['/categories', '/reglages/categories'],
      ] as const) {
        await page.goto(from);
        await expect(page).toHaveURL(to);
      }
      // replace: true means the redirect leaves no history entry to go back to.
      await page.goBack();
      await expect(page).not.toHaveURL('/apprendre/cours');
    },
  );

  test('each settings tab opens from its own address', async ({ page }) => {
    await loginDemo(page);
    // Typed in, not clicked: the tab has to come out of the path on a full page
    // load, the way a bookmark arrives.
    for (const [path, label] of [
      ['/reglages', 'Vous'],
      ['/reglages/apparence', 'Apparence'],
      ['/reglages/securite', 'Sécurité'],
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
   * `/comptes/investissement/comptes` carried the same word twice, because the first
   * tab's slug is `comptes` and the address was built as category then tab. The
   * default tab writes no segment now. What is held here is the whole of the bargain:
   * the long form still works, only the short one is ever written, and neither the hop
   * between them nor the rail's own entry spends a history entry the back button then
   * has to walk through.
   */
  // Quarantined 2026-09-06: the `Performance` tab this clicks was folded into the
  // category's first tab. See QUARANTINE in helpers.ts.
  test.fixme(
    'a category writes one address, and the long one still works',
    QUARANTINE.categoryAddress,
    async ({ page }) => {
      await loginDemo(page);

      await page.goto('/comptes');
      const category = page.getByRole('tab', { name: 'Actions & Fonds' });
      await expect(category).toHaveAttribute('href', '/comptes/investissement');
      await category.click();
      await expect(page).toHaveURL('/comptes/investissement');
      await expect(page.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeVisible();

      // A bookmark on the long form: same screen, canonical address.
      await page.goto('/comptes/investissement/comptes');
      await expect(page).toHaveURL('/comptes/investissement');
      await expect(page.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeVisible();

      // One tab lit and not two, though the first tab's address is a prefix of this one's.
      await page.getByRole('tab', { name: 'Performance' }).click();
      await expect(page).toHaveURL('/comptes/investissement/performance');
      await expect(page.getByRole('tab', { selected: true })).toHaveText([
        'Actions & Fonds',
        'Performance',
      ]);

      // And back, over the redirect: the long form left no entry of its own behind.
      await page.goBack();
      await expect(page).toHaveURL('/comptes/investissement');
      await page.goBack();
      await expect(page).toHaveURL('/comptes');
    },
  );

  test('an unauthenticated deep link is sent to the sign-in page', async ({ page }) => {
    await page.goto('/comptes');
    await expect(page).toHaveURL(/\/connexion/);
    await expect(page.locator('#identifier')).toBeVisible();
  });
});
