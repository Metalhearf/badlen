import { test, expect } from '@playwright/test';
import { login } from './helpers';

test.beforeEach(async ({ page }) => {
  await login(page);
});

// Each sidebar entry navigates to its route and becomes the active link.
// Exact name matching avoids clashing with simulator entries whose labels
// contain these words (e.g. "Simulateur de patrimoine", "Budget mensuel").
const NAV: { label: string; path: RegExp }[] = [
  { label: 'Patrimoine', path: /\/patrimoine$/ },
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

test('Patrimoine switches between the Comptes and Positions tabs', async ({ page }) => {
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vos comptes' })).toBeVisible();

  await page.getByRole('button', { name: 'Positions', exact: true }).click();
  await expect(page).toHaveURL(/\/patrimoine\/positions$/);
  await expect(page.getByText('Plus-value latente').first()).toBeVisible();

  await page.getByRole('button', { name: 'Comptes', exact: true }).click();
  await expect(page).toHaveURL(/\/patrimoine$/);
  await expect(page.getByRole('heading', { name: 'Vos comptes' })).toBeVisible();
});

// Simulators live in their own section; opening one renders its calculator.
test('opens a simulator (borrowing capacity)', async ({ page }) => {
  await page.getByRole('link', { name: "Capacité d'emprunt", exact: true }).click();
  await expect(page).toHaveURL(/\/outils\/capacite-emprunt$/);
  await expect(
    page.getByRole('heading', { name: "Calculateur de capacité d'emprunt" }),
  ).toBeVisible();
});
