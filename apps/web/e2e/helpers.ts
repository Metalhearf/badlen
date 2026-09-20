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
 * The quarantine.
 *
 * A nightly run of this suite was added on 2026-09-06, and an alarm that is red on its
 * first night is ignored by its third. The eleven tests listed here are marked
 * `test.fixme` with the reason they carry: they stay in the file, they stay readable,
 * they say why, and they are counted apart from the passes rather than deleted or
 * silently skipped.
 *
 * They were found on 2026-09-06 by replaying every spec file of `main` one file at a
 * time, against the API, the database and the pinned Playwright image CI uses. What
 * follows is the whole inventory, one line per entry: the test, whether what it walks
 * to is RETIRED or still LIVE, and what stops being checked while it sits here.
 *
 * "We do not lose the coverage of a page that no longer exists" is true of THREE of the
 * eleven and of no others. Those three:
 *
 *  - navigation.spec.ts, the `Positions` entry of the sidebar table -- RETIRED: the
 *    sidebar lists no such link (components/navigation.ts) and `/positions` redirects
 *    to LINES_PATH (App.tsx:143). Nothing is given up.
 *  - navigation.spec.ts, the `Transactions` entry of that same table -- RETIRED: same
 *    proof, components/navigation.ts. Nothing is given up.
 *  - navigation.spec.ts, 'Comptes and Positions are two pages, each reached from the
 *    sidebar' -- RETIRED: it holds an invariant the app no longer has, two sidebar
 *    entries with no tab bar between them. That `/comptes` opens at all stays covered
 *    by the `Comptes` entry of the table, which passes.
 *
 * The other EIGHT walk to something still alive. Their coverage is lost -- not already
 * lost -- and it stays lost until they are repaired:
 *
 *  - routing.spec.ts, 'browser reload on an inner page keeps the page' -- LIVE
 *    invariant, dead example: the page it reloads is `/positions`. Given up: that a
 *    browser RELOAD keeps you on the page. Nothing else checks it; the neighbouring
 *    'deep link straight to an inner page' does a `goto` and never a reload.
 *  - routing.spec.ts, 'the <Navigate> redirects still redirect' -- LIVE: of the eight
 *    pairs in its table exactly one is dead, `/patrimoine/positions` to `/positions`
 *    (App.tsx:145-147). The other seven still redirect -- App.tsx:151 (`/patrimoine`),
 *    :136 (`comptes-v2` and its deep form), :171-172 (`/outils`), :150
 *    (`/patrimoine/ajouter`), :176 (`/apprendre/cours`), :163-164 (`/categories`) --
 *    and App.tsx's own comments say every one of those addresses is in somebody's
 *    bookmarks. Given up: those seven, and the `goBack` assertion that proves
 *    `replace: true`.
 *  - routing.spec.ts, 'a category writes one address, and the long one still works' --
 *    LIVE: only the click on a `Performance` tab is stale, `categoryTabs` opening two
 *    tabs now, contents then transactions (components/accounts/categories.ts:177-184).
 *    Given up: a category's canonical address, the long form still landing on it, and
 *    the back button not having to walk that hop.
 *  - navigation.spec.ts, 'Comptes opens a category on the accounts it holds' -- LIVE:
 *    only the address it expects has changed. Given up: that a category opens on the
 *    accounts filed under it, with its tab lit.
 *  - transactions.spec.ts, all three of its tests -- LIVE: only the sidebar link they
 *    start from is gone. The ledger is at `/comptes/operations` and its gestures are
 *    all there (components/accounts/OperationsOverview.tsx:299 to enter one, :751 to
 *    delete a row, :594 to confirm it). Given up: entering an operation, editing one,
 *    deleting one -- and nothing else walks those three end to end.
 *  - accounts.spec.ts, 'opens an account, archives it, reopens it, then deletes it' --
 *    LIVE: only the final address has changed, and the four gestures exist
 *    (components/accounts/AccountActions.tsx:92 to archive and unarchive, :95 and :110
 *    to delete). Given up: the whole journey, and with it every executing test in that
 *    file -- accounts.spec.ts now runs nothing at all.
 *
 * None of the eight is to be left standing, and none of them is to be deleted. They are
 * to be REWRITTEN against the screen that replaced the page, in a piece of work of its
 * own: lifting one means deciding what it should walk now, which is a product decision
 * rather than a test repair. Never lift one by rewriting the assertion until it passes.
 *
 * The bar for anything joining this list: a target that no longer exists costs nothing
 * and may be added. Anything that gives up live coverage, like the eight above, is a
 * debt and is only admitted with the rewrite booked with it. A correct test on a live
 * route is not quarantined at all for being flaky -- a twelfth was, on 2026-09-06, and
 * was taken back out, because it walks `/performance` and `/performance` is alive.
 *
 * **State, 2026-09-07: the list is empty.** All eleven were rewritten by the branch that
 * decided what they should walk -- the one that folded the wealth section into one
 * sidebar entry and one screen at `/patrimoine` -- which is the piece of work booked
 * above, and each lifting is annotated where the test stands ("Out of quarantine"). The
 * three reasons below are kept, and so is the rule: they are what the next mise en
 * quarantaine is declared with, and the paragraphs above are what it is measured
 * against. Nothing is quarantined at the moment, and that is the state to keep.
 */
const quarantined = (description: string) => ({
  annotation: { type: 'quarantined', description },
});

/**
 * What a quarantined declaration is handed, so a table can carry one as a field.
 *
 * @contract Read by nobody today: the list is empty (see the state note above). It is the
 * shape the next entry is declared with, and taking it out would make the next
 * quarantine a hand-written annotation object per test.
 */
export type Quarantine = ReturnType<typeof quarantined>;

/** @contract The three reasons, kept for the next entry. See `Quarantine` just above. */
export const QUARANTINE = {
  /** `/positions` was retired on 2026-08-16: both of its addresses now land on
   *  `/comptes/lignes`, a tab of the accounts screen, and the sidebar carries no
   *  `Positions` entry at all. Four entries carry this reason and they do not cost the
   *  same: two of them walk live ground, and the inventory above says what each gives
   *  up. */
  positionsRetired: quarantined(
    'since 2026-09-06: /positions was retired on 2026-08-16 and both of its addresses now land on /comptes/lignes; see QUARANTINE in helpers.ts for what each test carrying this reason gives up',
  ),
  /** The ledger of operations moved under `/comptes/operations`, and the sidebar's
   *  `Transactions` entry went with it: `/transactions` redirects there. The ledger
   *  itself is alive, so everything here but the sidebar entry is live coverage owed a
   *  rewrite. */
  ledgerMoved: quarantined(
    'since 2026-09-06: the sidebar carries no Transactions entry; the ledger itself is alive at /comptes/operations, so the three gestures are uncovered until these are rewritten there',
  ),
  /** A category's address stops at the category (`/comptes/investissement`) rather than
   *  naming its first tab, and the `Performance` tab of a category was folded into that
   *  first tab. */
  categoryAddress: quarantined(
    "since 2026-09-06: a category's address no longer ends in /comptes, and its Performance tab was folded into the first one; these walk live screens, so their coverage is lost until they are rewritten against what replaced the page",
  ),
} as const;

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
