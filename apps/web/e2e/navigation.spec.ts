import { test, expect } from '@playwright/test';
import { fromLocale, loginDemo, progressFr, TIER_KEYS } from './helpers';

// Everything here only reads, so it runs on the seeded demo account: no secret
// needed and the dataset is the same on any machine.
test.beforeEach(async ({ page }) => {
  await loginDemo(page);
});

// Each sidebar entry navigates to its route and becomes the active link. Exact
// name matching avoids clashing with simulator entries whose labels contain
// these words (e.g. "Simulateur de patrimoine", "Budget mensuel"). PATRIMOINE is one
// entry leading to the wealth screen: Positions and Transactions are two of its tabs
// and the categories are read off the screen itself.
// Progression has no entry: the progress block covers it, see below. Catégories has
// none either: the page was taken apart, its donut went to the dashboard and its tree
// to a settings tab, so what is left of /categories is a redirect, asserted with the
// other ones in routing.spec.ts.
const NAV: { label: string; path: RegExp }[] = [
  { label: 'Patrimoine', path: /\/patrimoine$/ },
  { label: 'Frais', path: /\/frais$/ },
  { label: 'Conseils', path: /\/conseils$/ },
  { label: 'Budget', path: /\/budget$/ },
  { label: 'Évolution', path: /\/evolution$/ },
  // Flaky in a full run and green when this file runs alone: it dies in `beforeEach`
  // waiting for the demo button, which `Login.tsx` only renders once `GET /auth/config`
  // has answered and which it silently drops when that call fails. Why the call fails in
  // company has not been established; the repair is owed at the sign-in screen, which
  // should not go quiet. Not quarantined: /performance is alive and this test is right.
  { label: 'Performance', path: /\/performance$/ },
  { label: 'Projections', path: /\/projections$/ },
];

// The sidebar is the list above and nothing else: an entry taken off has to
// disappear from it rather than only stop being clicked. Without this, the entry
// removed by the refactor would leave no trace in either direction.
test('the dismantled Catégories entry is gone from the sidebar', async ({ page }) => {
  await expect(page.getByRole('link', { name: 'Catégories', exact: true })).toHaveCount(0);
});

// The entries that became one. Positions and Transactions are tabs of the wealth
// screen now, and neither is a sidebar entry any more.
test('the old wealth entries are gone from the sidebar', async ({ page }) => {
  for (const gone of ['Positions', 'Transactions']) {
    await expect(page.getByRole('link', { name: gone, exact: true })).toHaveCount(0);
  }
});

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

// The categories are read off the wealth screen itself, real estate among them, each
// name a link straight onto its own screen.
test('the categories are read off the wealth screen, real estate included', async ({ page }) => {
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Patrimoine', level: 1 })).toBeVisible();

  const property = page.getByRole('link', { name: 'Immobilier', exact: true });
  await expect(property).toHaveAttribute('href', '/immobilier');
  await property.click();
  await expect(page).toHaveURL(/\/immobilier$/);
});

// Every held line at once, and every operation at once: two readings that cross the
// envelopes, and a bar of tabs over the section's home rather than two sidebar entries.
test('the two cross-cutting readings are tabs of the wealth screen', async ({ page }) => {
  await page.getByRole('link', { name: 'Patrimoine', exact: true }).click();

  await page.getByRole('tab', { name: 'Vos lignes', exact: true }).click();
  await expect(page).toHaveURL(/\/lignes$/);
  await expect(page.getByText('Plus-value latente').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Vos opérations', exact: true }).click();
  await expect(page).toHaveURL(/\/operations$/);
});

// The accounts screen opens on its categories, and a category opens on the accounts
// filed under it: the two levels the sidebar entry leads to, one click apart.
// Named for the section rather than for a sidebar entry: both the entry this walk starts
// from and the address it lands on have moved before, and a name tied to either goes
// stale without the walk changing.
test('a category opens on the accounts it holds', async ({ page }) => {
  await page.goto('/patrimoine');
  await page.getByRole('link', { name: 'Actions & fonds', exact: true }).click();
  await expect(page).toHaveURL(/\/investissement$/);
  await expect(page.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Comptes', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

// Simulators are one hub page with a rail of tabs. The two halves of the property
// question are two entries of that rail, under the family that names them, where they
// used to be one entry and a chip the rail could not show.
test('opens each half of the property question from the rail', async ({ page }) => {
  await page.getByRole('link', { name: 'Simulateurs', exact: true }).click();
  await page.getByRole('tab', { name: 'Mensualité de prêt', exact: true }).click();
  await expect(page).toHaveURL(/\/outils\/mensualite-pret$/);

  await page.getByRole('tab', { name: "Capacité d'emprunt", exact: true }).click();
  await expect(page).toHaveURL(/\/outils\/capacite-emprunt$/);
  await expect(page.getByText('Mensualité maximale')).toBeVisible();
});

// The Learn area lands on the course contents; a chapter is a deep-linkable page listing
// its lessons, with prev/next navigation between chapters and back to the contents.
test('opens a course chapter and walks to the next one', async ({ page }) => {
  await page.getByRole('link', { name: 'Apprendre', exact: true }).click();
  await expect(page).toHaveURL(/\/apprendre$/);

  await page.getByRole('link', { name: /Chapitre 1/ }).click();
  await expect(page).toHaveURL(/\/apprendre\/cours\/[a-z-]+$/);
  await expect(page.getByText('À retenir')).toBeVisible();

  await page.getByRole('link', { name: /^Chapitre suivant/ }).click();
  await expect(page.getByRole('link', { name: /^Chapitre précédent/ })).toBeVisible();
  await page.getByRole('link', { name: 'Le cours' }).click();
  await expect(page).toHaveURL(/\/apprendre$/);
});

// Progress is local: a chapter the demo sample does not touch starts from zero.
const FRESH_CHAPTER = '/apprendre/cours/immobilier-et-credit';

/**
 * The demo announces its course achievements on every load, bottom right, where a lesson
 * ends on Continue; a pointer resting on a toast holds it, so they are closed first.
 */
async function closeToasts(page: import('@playwright/test').Page) {
  const close = page.getByRole('button', { name: 'Fermer', exact: true });
  await expect(close.first()).toBeVisible();
  while ((await close.count()) > 0) await close.first().click();
}

test('Continue counts a lesson and opens the next one', async ({ page }) => {
  await page.goto(FRESH_CHAPTER);
  await expect(page.getByText(/^0\/\d+$/)).toBeVisible();

  await page.getByRole('link', { name: 'Commencer' }).click();
  await expect(page).toHaveURL(/\/immobilier-et-credit\/usage-ou-placement$/);
  await closeToasts(page);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page).toHaveURL(/\/immobilier-et-credit\/le-levier-et-le-cout-complet-de-la-dette$/);

  await page.getByRole('link', { name: 'Sommaire' }).click();
  await expect(page.getByText(/^1\/\d+$/)).toBeVisible();
});

test('a missed question is promised back for review', async ({ page }) => {
  await page.goto(`${FRESH_CHAPTER}/usage-ou-placement`);
  // Walk the options until one is wrong, so the test does not hardcode the answer.
  const block = page.locator('[data-quiz-question]').first();
  const options = block.locator('button');
  const feedback = block.getByRole('status');
  await expect(options.first()).toBeVisible();
  for (let i = 0; i < (await options.count()); i += 1) {
    await options.nth(i).click();
    await expect(feedback).toHaveText(/^(Exact\.|Non\.)/);
    if ((await feedback.innerText()).startsWith('Non.')) break;
  }
  await expect(feedback).toContainText('Cette question reviendra en révision.');
});

// The add hub separates what you create: a container (an account) in section 1,
// a line inside an existing one in section 2. A line form always starts by
// asking which account it lands in.
test('the add hub separates accounts from lines', async ({ page }) => {
  await page.goto('/ajouter');
  await expect(page.getByRole('heading', { name: '1. Ouvrir un compte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2. Garnir un compte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Biens détenus en direct' })).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: 'Actions & fonds' }).click();
  await expect(page).toHaveURL(/\/ajouter\/titres$/);
  await expect(page.getByText('Compte de destination')).toBeVisible();
});

// Achievements: the four tiers are listed, and the sidebar block shows where the
// reader stands. The demo account is read-only, so the API reports it complete.
//
// Each tier is identified by its name, not by a "Palier N" prefix: the cards carry no
// numbering, the name, the mark and the fixed order already placing a tier. The names
// come from the locale file rather than being spelled out here.
test('the progression page lists the four tiers', async ({ page }) => {
  await page.goto('/progression');
  for (const key of TIER_KEYS) {
    await expect(
      page.getByRole('heading', { name: fromLocale(progressFr.tiers, key).name, exact: true }),
    ).toBeVisible();
  }

  // Unfolding a tier reveals what it makes possible in the app. That row replaced
  // the old "Récompense" promise, so it is what gets asserted. Which tier starts
  // open depends on where the account stands, hence the aria-expanded check rather
  // than a blind click that could fold it back.
  const first = fromLocale(progressFr.tiers, '1');
  const header = page
    .getByRole('button')
    .filter({ has: page.getByRole('heading', { name: first.name, exact: true }) });
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
  await expect(header).toHaveAttribute('aria-expanded', 'true');

  await expect(page.getByText(progressFr.capability).first()).toBeVisible();
  await expect(page.getByText(first.capability)).toBeVisible();
  await expect(page.getByText(fromLocale(progressFr.items, 'account_created').label)).toBeVisible();
});

test('the sidebar shows the tier being worked on', async ({ page }) => {
  // The chip sits under the brand and is the only way in: no menu entry doubles
  // for it, in either shell. Counting is scoped to the desktop sidebar (the first
  // aside; the second is the mobile drawer, which carries its own copy of the same
  // chip) and matches on the destination, so it stays honest whatever the chip says.
  await expect(page.getByRole('link', { name: 'Progression', exact: true })).toHaveCount(0);
  const sidebar = page.locator('aside').first();
  const chip = sidebar.locator('a[href="/progression"]');
  await expect(chip).toHaveCount(1);

  // It names the tier being worked on, or the last one once everything is earned.
  // The fraction came off (the ring around the mark already draws it); the ring and
  // the name stayed.
  const names = TIER_KEYS.map((key) => fromLocale(progressFr.tiers, key).name);
  await expect(chip).toHaveAccessibleName(new RegExp(names.join('|')));

  await chip.click();
  await expect(page).toHaveURL(/\/progression$/);
});

// An account opened on its own tab links straight to its line form, with itself
// preselected: the gesture lives on the account's own page, not in a row of a table.
test('an account links to its add-a-line form', async ({ page }) => {
  // The subject is the link on the account's own page, so the walk opens the category
  // straight: that the statement reaches one is asserted above.
  await page.goto('/crypto');
  await page.getByRole('link', { name: /Portefeuille crypto/ }).click();
  await page.getByRole('link', { name: 'Ajouter une ligne' }).click();
  await expect(page).toHaveURL(/\/ajouter\/crypto\?account=/);
  await expect(page.getByText('Compte de destination')).toBeVisible();
});
