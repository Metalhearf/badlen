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

// The Learn area opens on its course contents; a chapter is a deep-linkable page
// with prev/next navigation back to the contents.
test('opens a course chapter and walks to the next one', async ({ page }) => {
  await page.getByRole('link', { name: 'Apprendre', exact: true }).click();
  await page.getByRole('tab', { name: 'Cours', exact: true }).click();
  await expect(page).toHaveURL(/\/apprendre\/cours$/);

  await page.getByRole('link', { name: /Chapitre 1/ }).click();
  await expect(page).toHaveURL(/\/apprendre\/cours\/[a-z-]+$/);
  await expect(page.getByText('À retenir')).toBeVisible();

  await page.getByRole('link', { name: /Chapitre suivant/ }).click();
  await expect(page.getByRole('link', { name: /Chapitre précédent/ })).toBeVisible();
  await page.getByRole('link', { name: 'Sommaire du cours' }).click();
  await expect(page).toHaveURL(/\/apprendre\/cours$/);
});
