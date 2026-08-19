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
export const DEV_USER = {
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
  add: { tiles: Record<string, { title: string }> };
  accounts: {
    complete: string;
    blank: { action: string };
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
  '/immobilier',
  '/frais',
  // The categories screen: its list, and one category opened on its first tab. The
  // second entry is what walks the tab bar and the account list, which the list of
  // cards never renders.
  '/comptes',
  '/comptes/investissement',
  '/positions',
  '/ajouter',
  '/ajouter/courant',
  '/ajouter/titres',
  '/ajouter/crypto',
  // The ledger of every operation, at the address it moved to, and the old one beside it:
  // both are walked because both are in bookmarks and only one of them renders anything.
  '/comptes/operations',
  '/transactions',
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
