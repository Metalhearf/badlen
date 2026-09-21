import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

/**
 * Two ways into the app.
 *
 * The read-only demo account is seeded by the API and always available, so every
 * test that only reads uses it and needs no secret. Tests that write, or that
 * exercise password login itself, need a real account: pass its login through
 * E2E_USER and its password through E2E_PASSWORD. They skip themselves when the
 * password is missing rather than failing on a 401.
 */
const DEV_USER = {
  identifier: process.env.E2E_USER ?? '',
  password: process.env.E2E_PASSWORD ?? '',
};

export const hasDevCredentials = DEV_USER.identifier.length > 0 && DEV_USER.password.length > 0;

/** Log in through the sign-in form and wait for the app shell to render. */
export async function login(page: Page): Promise<void> {
  await page.goto('/connexion');
  await page.locator('#identifier').fill(DEV_USER.identifier);
  await page.locator('#password').fill(DEV_USER.password);
  await page.locator('button[type=submit]').click();
  // The sidebar navigation only exists once authenticated.
  await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
}

/** One-click sign-in as the seeded demo user (read-only, no credentials). */
export async function loginDemo(page: Page): Promise<void> {
  await page.goto('/connexion');
  await page.getByRole('button', { name: 'Découvrir la démo' }).click();
  await expect(page.getByRole('link', { name: 'Synthèse' })).toBeVisible();
}

/**
 * The quarantine, and it is empty.
 *
 * A nightly run of this suite was added on 2026-09-06, and an alarm that is red on its
 * first night is ignored by its third. So the eleven tests that were already failing on
 * `main` that day were marked `test.fixme` where they stood, each carrying its reason:
 * they stayed in their files, they stayed readable, and they were counted apart from
 * the passes rather than deleted or silently skipped. Every one of them walked to a page
 * that had moved, which is why none was repaired on the spot -- deciding what a test
 * should walk to instead is a product decision rather than a test repair.
 *
 * All eleven were rewritten on 2026-09-07, by the piece of work that decided it: the one
 * that folded the wealth section into one sidebar entry and one screen at `/patrimoine`.
 * Each lifting is annotated where the test stands ("Out of quarantine"). Nothing is
 * quarantined today, and that is the state to keep.
 *
 * What stays here is what the next entry would be declared with, and the bar it has to
 * clear. A target that no longer exists costs nothing and may be added. Anything that
 * gives up coverage of a screen that is still alive is a debt, and is only admitted with
 * the rewrite booked with it. A correct test on a live route is not quarantined at all
 * for being flaky -- a twelfth was, on 2026-09-06, and was taken back out, because it
 * walks `/performance` and `/performance` is alive. And an entry is never lifted by
 * rewriting its assertion until it passes.
 */
const quarantined = (description: string) => ({
  annotation: { type: 'quarantined', description },
});

/**
 * What a quarantined declaration is handed, so a table can carry one as a field.
 *
 * @contract Read by nobody today: the list is empty, as the docblock above says. It is
 * the shape the next entry is declared with, and taking it out would make the next
 * quarantine a hand-written annotation object per test.
 */
export type Quarantine = ReturnType<typeof quarantined>;

/**
 * @contract The three reasons the eleven carried. No test carries one any more; they are
 * kept because the note left where each lifted test stands names the one it was filed
 * under, and because they are what a reason looks like when the next entry needs one.
 */
export const QUARANTINE = {
  /** `/positions` was retired on 2026-08-16: both of its addresses now land on
   *  `/comptes/lignes`, a tab of the accounts screen, and the sidebar carries no
   *  `Positions` entry at all. Four entries were filed under it. */
  positionsRetired: quarantined(
    'since 2026-09-06: /positions was retired on 2026-08-16 and both of its addresses now land on /comptes/lignes',
  ),
  /** The ledger of operations moved under `/comptes/operations`, and the sidebar's
   *  `Transactions` entry went with it: `/transactions` redirects there. Four entries,
   *  three of which never reached the gestures they were about. */
  ledgerMoved: quarantined(
    'since 2026-09-06: the sidebar carries no Transactions entry; the ledger itself is alive at /comptes/operations',
  ),
  /** A category's address stops at the category (`/comptes/investissement`) rather than
   *  naming its first tab, and the `Performance` tab of a category was folded into that
   *  first tab. Three entries. */
  categoryAddress: quarantined(
    "since 2026-09-06: a category's address no longer ends in /comptes, and its Performance tab was folded into the first one",
  ),
} as const;

/**
 * One entry of a locale bundle, by key, or a failure naming the key that went missing.
 *
 * The bundles are records, so indexing one yields `T | undefined`. Handing that
 * `undefined` to a locator is not an error Playwright reports: `getByRole('heading',
 * { name: undefined })` matches every heading on the page, so a key renamed out of the
 * locale turns an assertion into a tautology that keeps passing. Asking through here
 * fails on the key instead.
 */
export function fromLocale<T>(bundle: Record<string, T>, key: string): T {
  const entry = bundle[key];
  if (entry === undefined) throw new Error(`missing locale key: ${key}`);
  return entry;
}

/**
 * The progression strings, read from the locale file the app itself renders. Tier
 * names and row labels are wording, and wording gets rewritten: a test that copies
 * them in becomes a second, silent source of truth that fails the day the first one
 * changes. Reading them here means a rename moves the assertion with it.
 */
export const progressFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/progress.json', import.meta.url), 'utf8'),
) as {
  capability: string;
  tiers: Record<string, { name: string; blurb: string; capability: string }>;
  items: Record<string, { label: string }>;
};

/** The four tiers, in the fixed order the page lists them. */
export const TIER_KEYS = ['1', '2', '3', '4'] as const;

/** The wealth strings, read from the locale for the same reason as `progressFr`:
 * the money journeys anchor on the gross/net picker and on the accounts card by
 * their visible label, and a reworded label should move the anchor with it. */
export const wealthFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/wealth.json', import.meta.url), 'utf8'),
) as {
  netWorth: { net: string; gross: string };
  addManual: { submit: string };
  add: { title: string; tiles: Record<string, { title: string }> };
  accounts: {
    complete: string;
    blank: { action: string };
    /** The tab labels, so a walk to one of an account's tabs names it from the locale. */
    tab: Record<string, string>;
    manage: {
      archive: string;
      unarchive: string;
      delete: string;
      deleteBody: string;
    };
  };
};

/** The settings labels, read from the locale for the same reason. */
export const settingsFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/settings.json', import.meta.url), 'utf8'),
) as Record<string, string>;

/** The sidebar's own labels, read from the locale for the same reason. */
export const commonFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/common.json', import.meta.url), 'utf8'),
) as Record<string, string>;

/** The transactions-page strings, read from the locale for the same reason as `wealthFr`:
 * the three one-line gestures anchor on button names and dialog titles, and a reworded
 * label should move the anchor with it rather than break the spec. */
export const pagesFr = JSON.parse(
  readFileSync(new URL('../src/i18n/locales/fr/pages.json', import.meta.url), 'utf8'),
) as Record<string, string>;

/**
 * Every page of the app, as one list.
 *
 * Two suites walk all of them and would otherwise each keep their own copy: the
 * content-security-policy walk and the accessibility audit. A route added to one
 * copy and not the other is a page nobody checks, so the inventory lives here.
 */
/** @contract One of the four route lists that build APP_ROUTES below, which both suites walk. */
export const TOOL_SLUGS = [
  'simulateur-patrimoine',
  'interets-composes',
  'objectif-epargne',
  'pret-immobilier',
  'budget-mensuel',
  'erosion-monetaire',
  'regle-72',
];

/** The course chapters, read from the content the app renders rather than listed. */
/** @contract One of the four route lists that build APP_ROUTES below, which both suites walk. */
export const COURSE_CHAPTERS = (
  JSON.parse(
    readFileSync(new URL('../src/i18n/locales/fr/course.json', import.meta.url), 'utf8'),
  ) as { chapters: Record<string, { slug: string }> }
).chapters;

/** @contract One of the four route lists that build APP_ROUTES below, which both suites walk. */
export const CHAPTER_SLUGS = Object.values(COURSE_CHAPTERS).map((c) => c.slug);

/**
 * The settings tabs, one route each, French on purpose: they are user-visible URL.
 * The landing tab is /reglages itself and so carries no segment.
 */
/** @contract One of the four route lists that build APP_ROUTES below, which both suites walk. */
export const SETTINGS_TABS = ['', 'apparence', 'securite', 'donnees', 'apropos'];

/** Reachable without a session. The reset route needs a token to render its form. */
export const PUBLIC_ROUTES = [
  '/connexion',
  '/mot-de-passe-oublie',
  '/reinitialiser?token=deadbeef',
];

/** Everything behind the sign-in, ending on the route that renders the 404 page. */
export const APP_ROUTES = [
  '/',
  '/conseils',
  '/frais',
  // The wealth screen: its home, and one category opened on its first tab. The second
  // entry is what walks the tab bar and the account list, which the list of cards
  // never renders.
  '/patrimoine',
  '/patrimoine/investissement',
  // The one category with a page of its own, at the same shape of address as the rest.
  '/patrimoine/immobilier',
  '/ajouter',
  '/ajouter/courant',
  '/ajouter/titres',
  '/ajouter/crypto',
  // The two readings that cross the envelopes, each a tab of that screen: every held
  // line at once, and every operation at once. They were two pages of their own, at
  // /positions and /transactions, and neither address exists any more.
  '/patrimoine/lignes',
  '/patrimoine/operations',
  '/categories',
  '/budget',
  '/evolution',
  '/performance',
  '/projections',
  ...TOOL_SLUGS.map((s) => `/outils/${s}`),
  '/apprendre',
  '/apprendre/concepts',
  // The vocabulary of one card, opened by the query a cross reference carries: the
  // definitions are collapsed until something asks for them, so walking the cards alone
  // would audit sixteen closed disclosures and none of the sixty rows behind them.
  '/apprendre/concepts?terme=taux-de-retrait',
  '/apprendre/pyramide',
  ...CHAPTER_SLUGS.map((s) => `/apprendre/cours/${s}`),
  '/progression',
  ...SETTINGS_TABS.map((t) => (t ? `/reglages/${t}` : '/reglages')),
  '/pas-une-route',
];
