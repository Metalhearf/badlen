import { test, expect, type Page } from '@playwright/test';
import { loginDemo, progressFr, QUARANTINE, TIER_KEYS, type Quarantine } from './helpers';

// Everything here only reads, so it runs on the seeded demo account: no secret
// needed and the dataset is the same on any machine.
test.beforeEach(async ({ page }) => {
  await loginDemo(page);
});

// Each sidebar entry navigates to its route and becomes the active link. Exact
// name matching avoids clashing with simulator entries whose labels contain
// these words (e.g. "Simulateur de patrimoine", "Budget mensuel"). Comptes and
// Immobilier are sidebar entries of PATRIMOINE, at sibling addresses.
// Progression has no entry: the progress block covers it, see below. Catégories
// has none either: the page was taken apart, its donut went to the dashboard and
// its tree to a settings tab, so what is left of /categories is a redirect,
// asserted with the other ones in routing.spec.ts.
//
// An entry carrying `quarantine` names a sidebar entry the app stopped carrying: it is
// declared `test.fixme` under that reason instead of being deleted, so what went away
// stays readable here. One table and one body, so an entry added or renamed cannot be
// added to half of them. See QUARANTINE in helpers.ts.
const NAV: { label: string; path: RegExp; quarantine?: Quarantine }[] = [
  { label: 'Comptes', path: /\/comptes$/ },
  { label: 'Immobilier', path: /\/immobilier$/ },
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
  // The sidebar carries no entry of this name any more: /positions was retired.
  { label: 'Positions', path: /\/positions$/, quarantine: QUARANTINE.positionsRetired },
  // Nor of this one: the ledger moved under /comptes/operations.
  { label: 'Transactions', path: /\/transactions$/, quarantine: QUARANTINE.ledgerMoved },
];

// The sidebar is the list above and nothing else: an entry taken off has to
// disappear from it rather than only stop being clicked. Without this, the entry
// removed by the refactor would leave no trace in either direction.
test('the dismantled Catégories entry is gone from the sidebar', async ({ page }) => {
  await expect(page.getByRole('link', { name: 'Catégories', exact: true })).toHaveCount(0);
});

for (const { label, path, quarantine } of NAV) {
  const walk = async ({ page }: { page: Page }) => {
    await page.getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  };
  if (quarantine) test.fixme(`navigates to ${label}`, quarantine, walk);
  else test(`navigates to ${label}`, walk);
}

// What this held: two sidebar entries, and no tab bar between them, each one a page of
// its own that a click reached directly.
//
// Quarantined 2026-09-06: there is one entry now, not two. See QUARANTINE in helpers.ts.
test.fixme(
  'Comptes and Positions are two pages, each reached from the sidebar',
  QUARANTINE.positionsRetired,
  async ({ page }) => {
    await page.getByRole('link', { name: 'Comptes', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Comptes', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Positions', exact: true })).toHaveCount(0);

    await page.getByRole('link', { name: 'Positions', exact: true }).click();
    await expect(page).toHaveURL(/\/positions$/);
    await expect(page.getByText('Plus-value latente').first()).toBeVisible();
  },
);

// The accounts screen opens on its categories, and a category opens on the accounts
// filed under it: the two levels the sidebar entry leads to, one click apart.
//
// Quarantined 2026-09-06: the address stops at the category. See QUARANTINE in helpers.ts.
test.fixme(
  'Comptes opens a category on the accounts it holds',
  QUARANTINE.categoryAddress,
  async ({ page }) => {
    await page.getByRole('link', { name: 'Comptes', exact: true }).click();
    await page.getByRole('link', { name: /Actions & Fonds/ }).click();
    await expect(page).toHaveURL(/\/comptes\/investissement\/comptes$/);
    await expect(page.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Comptes', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  },
);

// Simulators are one hub page with a rail of tabs; pick the mortgage tool there.
test('opens the mortgage simulator and switches to capacity mode', async ({ page }) => {
  await page.getByRole('link', { name: 'Simulateurs', exact: true }).click();
  await page.getByRole('tab', { name: 'Prêt immobilier', exact: true }).click();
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

// Reading state is local: marking a section moves the progress counter, and a
// section answered correctly marks itself. A chapter the demo sample does not
// touch keeps these two starting from zero.
const FRESH_CHAPTER = '/apprendre/cours/immobilier-et-credit';

/** Reads the "done/total" counter of the sticky chapter bar. */
async function counter(page: import('@playwright/test').Page) {
  return (
    await page
      .getByText(/^\d+\/\d+$/)
      .first()
      .innerText()
  ).split('/');
}

test('marks a section as read by hand', async ({ page }) => {
  await page.goto(FRESH_CHAPTER);
  await expect(page.locator('ol').first()).toBeVisible();
  const [done, total] = await counter(page);
  expect(done).toBe('0');

  await page.getByRole('button', { name: 'Marquer comme lu' }).first().click();
  await expect(page.getByRole('button', { name: 'Lu', exact: true }).first()).toBeVisible();
  await expect(page.getByText(`1/${total}`)).toBeVisible();
});

test('answering a section quiz correctly ticks it off', async ({ page }) => {
  await page.goto(FRESH_CHAPTER);
  // Scoped to the content: the app sidebar is an <aside> too.
  const quiz = page.locator('main aside').first();
  await expect(quiz).toBeVisible();

  // Walk the options of each question until the feedback reads "Exact.", so the
  // test does not hardcode which answer is the right one.
  for (const block of await quiz.locator('[data-quiz-question]').all()) {
    const options = block.locator('button');
    const feedback = block.getByText(/^(Exact\.|Non\.)/).first();
    for (let i = 0; i < (await options.count()); i += 1) {
      await options.nth(i).click();
      // Wait for the verdict to render before reading it.
      await expect(feedback).toBeVisible();
      if ((await feedback.innerText()).startsWith('Exact.')) break;
    }
  }

  await expect(page.getByRole('button', { name: 'Lu', exact: true }).first()).toBeVisible();
  const [done] = await counter(page);
  expect(done).toBe('1');
});

// The add hub separates what you create: a container (an account) in section 1,
// a line inside an existing one in section 2. A line form always starts by
// asking which account it lands in.
test('the add hub separates accounts from lines', async ({ page }) => {
  await page.goto('/ajouter');
  await expect(page.getByRole('heading', { name: '1. Ouvrir un compte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '2. Garnir un compte' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Biens détenus en direct' })).toBeVisible();

  await page.getByRole('link', { name: 'Actions & fonds' }).click();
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
      page.getByRole('heading', { name: progressFr.tiers[key].name, exact: true }),
    ).toBeVisible();
  }

  // Unfolding a tier reveals what it makes possible in the app. That row replaced
  // the old "Récompense" promise, so it is what gets asserted. Which tier starts
  // open depends on where the account stands, hence the aria-expanded check rather
  // than a blind click that could fold it back.
  const first = progressFr.tiers['1'];
  const header = page
    .getByRole('button')
    .filter({ has: page.getByRole('heading', { name: first.name, exact: true }) });
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
  await expect(header).toHaveAttribute('aria-expanded', 'true');

  await expect(page.getByText(progressFr.capability).first()).toBeVisible();
  await expect(page.getByText(first.capability)).toBeVisible();
  await expect(page.getByText(progressFr.items.account_created.label)).toBeVisible();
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
  const names = TIER_KEYS.map((key) => progressFr.tiers[key].name);
  await expect(chip).toHaveAccessibleName(new RegExp(names.join('|')));

  await chip.click();
  await expect(page).toHaveURL(/\/progression$/);
});

// An account opened on its own tab links straight to its line form, with itself
// preselected: the gesture lives on the account's own page, not in a row of a table.
test('an account links to its add-a-line form', async ({ page }) => {
  await page.getByRole('link', { name: 'Comptes', exact: true }).click();
  await page
    .getByRole('link', { name: /Crypto/ })
    .first()
    .click();
  await page.getByRole('link', { name: /Portefeuille crypto/ }).click();
  await page.getByRole('link', { name: 'Ajouter une ligne' }).click();
  await expect(page).toHaveURL(/\/ajouter\/crypto\?account=/);
  await expect(page.getByText('Compte de destination')).toBeVisible();
});
