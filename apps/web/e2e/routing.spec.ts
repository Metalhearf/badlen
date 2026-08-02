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
    await page.goto('/patrimoine/positions');
    await expect(page.getByRole('tab', { name: 'Positions' })).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL('/patrimoine/positions');
    await expect(page.getByRole('tab', { name: 'Positions' })).toBeVisible();
  });

  test('the back button walks the history back', async ({ page }) => {
    await loginDemo(page);
    // `exact`, so this stays pinned to the nav entry whatever the shell is renamed to.
    // The sidebar's main action was briefly named after the wealth page as well, and a
    // loose match on "Patrimoine" then reached both. "Ajouter un actif" no longer does,
    // so the loose form would pass today, but the guard is what caught it, so it stays.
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

  test('the <Navigate> redirects still redirect', async ({ page }) => {
    await loginDemo(page);
    for (const [from, to] of [
      ['/comptes', '/patrimoine'],
      ['/positions', '/patrimoine/positions'],
      ['/outils', '/outils/simulateur-patrimoine'],
      ['/patrimoine/ajouter', '/ajouter'],
      ['/apprendre/cours', '/apprendre'],
    ] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    }
    // replace: true means the redirect leaves no history entry to go back to.
    await page.goBack();
    await expect(page).not.toHaveURL('/apprendre/cours');
  });

  test('each settings tab opens from its own address', async ({ page }) => {
    await loginDemo(page);
    // Typed in, not clicked: the tab has to come out of the path on a full page
    // load, the way a bookmark arrives.
    for (const [path, label] of [
      ['/reglages', 'Vous'],
      ['/reglages/apparence', 'Apparence'],
      ['/reglages/securite', 'Sécurité'],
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
    // Those URL are in bookmarks, and ?tab=administration was the account menu's
    // own link. Every one of them reaches the tab its content moved to.
    for (const [from, to] of [
      ['/reglages?tab=profil', '/reglages'],
      ['/reglages?tab=compte', '/reglages'],
      ['/reglages?tab=cles', '/reglages/securite'],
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
    await page.goto('/apprendre/glossaire');
    await expect(page).toHaveURL('/apprendre/glossaire');
    await page.goBack();
    await expect(page).toHaveURL('/apprendre/concepts');
  });

  test('an unauthenticated deep link is sent to the sign-in page', async ({ page }) => {
    await page.goto('/patrimoine');
    await expect(page).toHaveURL(/\/connexion/);
    await expect(page.locator('#identifier')).toBeVisible();
  });
});
