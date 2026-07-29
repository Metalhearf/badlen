import { test, expect } from '@playwright/test';
import { login } from './helpers';

test.beforeEach(async ({ page }) => {
  await login(page);
});

// Each sidebar entry navigates to its route and becomes the active link. Exact
// name matching avoids clashing with simulator entries whose labels contain
// these words (e.g. "Simulateur de patrimoine", "Budget mensuel"). Comptes and
// Positions are tabs of the merged Patrimoine page, not sidebar entries.
const NAV: { label: string; path: RegExp }[] = [
  { label: 'Patrimoine', path: /\/patrimoine$/ },
  { label: 'Immobilier', path: /\/immobilier$/ },
  { label: 'Frais', path: /\/frais$/ },
  { label: 'Conseils', path: /\/conseils$/ },
  { label: 'Transactions', path: /\/transactions$/ },
  { label: 'Catégories', path: /\/categories$/ },
  { label: 'Budget', path: /\/budget$/ },
  { label: 'Évolution', path: /\/evolution$/ },
  { label: 'Performance', path: /\/performance$/ },
  { label: 'Projections', path: /\/projections$/ },
];

for (const { label, path } of NAV) {
  test(`navigates to ${label}`, async ({ page }) => {
    await page.getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
}

// Comptes and Positions are two tabs of the Patrimoine page.
test('Patrimoine tabs render Comptes and Positions', async ({ page }) => {
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vos comptes' })).toBeVisible();

  await page.getByRole('link', { name: 'Positions', exact: true }).click();
  await expect(page).toHaveURL(/\/patrimoine\/positions$/);
  await expect(page.getByText('Plus-value latente').first()).toBeVisible();
});

// The Comptes tab can list every account (Détaillé) or group by category.
test('Comptes tab toggles between detailed and grouped views', async ({ page }) => {
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
  await page.getByRole('button', { name: 'Détaillé', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Catégorie' })).toBeVisible();
  await page.getByRole('button', { name: 'Groupé', exact: true }).click();
});

// Simulators are one hub page with a rail; pick the mortgage tool from the rail.
test('opens the mortgage simulator and switches to capacity mode', async ({ page }) => {
  await page.getByRole('link', { name: 'Simulateurs', exact: true }).click();
  await page.getByRole('link', { name: 'Prêt immobilier', exact: true }).click();
  await expect(page).toHaveURL(/\/outils\/pret-immobilier$/);
  await page.getByRole('button', { name: "Capacité d'emprunt", exact: true }).click();
  await expect(page.getByText('Mensualité maximale')).toBeVisible();
});

// The Learn area lands on the course contents; a chapter is a deep-linkable page
// with prev/next navigation back to the contents.
test('opens a course chapter and walks to the next one', async ({ page }) => {
  await page.getByRole('link', { name: 'Apprendre', exact: true }).click();
  await expect(page).toHaveURL(/\/apprendre$/);

  await page.getByRole('link', { name: /Chapitre 1/ }).click();
  await expect(page).toHaveURL(/\/apprendre\/cours\/[a-z-]+$/);
  await expect(page.getByText('À retenir')).toBeVisible();

  // Two of each: the icon in the sticky bar and the labelled card at the end.
  await page.getByRole('link', { name: 'Chapitre suivant', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Chapitre précédent', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Le cours' }).click();
  await expect(page).toHaveURL(/\/apprendre$/);
});

// Reading state is local: ticking a section moves the progress counter, and the
// quiz next to it grades an answer in place.
test('answers a section quiz and marks the section as read', async ({ page }) => {
  await page.goto('/apprendre/cours/arithmetique-du-long-terme');
  const firstSection = page.locator('ol').first();
  await expect(firstSection).toBeVisible();

  // Any option reveals the answer, so the assertion does not depend on content.
  await page
    .getByRole('button', { name: /^Il manque/ })
    .first()
    .click();
  await expect(page.getByText(/^(Exact\.|Non\.)/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Marquer comme lu' }).first().click();
  await expect(page.getByRole('button', { name: 'Lu', exact: true }).first()).toBeVisible();
  await expect(page.getByText('1/6')).toBeVisible();
});
