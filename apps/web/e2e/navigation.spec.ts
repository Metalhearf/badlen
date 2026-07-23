import { test, expect } from '@playwright/test';
import { login } from './helpers';

test.beforeEach(async ({ page }) => {
  await login(page);
});

// Each sidebar entry navigates to its route and becomes the active link. Exact
// name matching avoids clashing with simulator entries whose labels contain
// these words (e.g. "Patrimoine futur", "Budget mensuel"). Comptes/Positions/
// Immobilier live under the (expanded-by-default) Patrimoine group.
const NAV: { label: string; path: RegExp }[] = [
  { label: 'Comptes', path: /\/patrimoine$/ },
  { label: 'Positions', path: /\/patrimoine\/positions$/ },
  { label: 'Immobilier', path: /\/immobilier$/ },
  { label: 'Conseils', path: /\/conseils$/ },
  { label: 'Profil', path: /\/profil$/ },
  { label: 'Importer', path: /\/import$/ },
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

// Comptes and Positions are now distinct sidebar entries (no in-page tabs).
test('Comptes and Positions render their views', async ({ page }) => {
  await page.getByRole('link', { name: 'Comptes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vos comptes' })).toBeVisible();

  await page.getByRole('link', { name: 'Positions', exact: true }).click();
  await expect(page).toHaveURL(/\/patrimoine\/positions$/);
  await expect(page.getByText('Plus-value latente').first()).toBeVisible();
});

// The Comptes table can list every account (Détaillé) or group by category.
test('Comptes toggles between detailed and grouped views', async ({ page }) => {
  await page.getByRole('link', { name: 'Comptes', exact: true }).click();
  await page.getByRole('button', { name: 'Détaillé', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Catégorie' })).toBeVisible();
  await page.getByRole('button', { name: 'Groupé', exact: true }).click();
});

// Simulators live in a collapsible section, folded by default: expand it first.
test('opens the mortgage simulator and switches to capacity mode', async ({ page }) => {
  await page.getByRole('button', { name: /Simulateurs/ }).click();
  await page.getByRole('link', { name: 'Prêt immobilier', exact: true }).click();
  await expect(page).toHaveURL(/\/outils\/pret-immobilier$/);
  await page.getByRole('button', { name: "Capacité d'emprunt", exact: true }).click();
  await expect(page.getByText('Mensualité maximale')).toBeVisible();
});
