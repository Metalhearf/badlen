/**
 * What every tool in this directory needs before it can measure anything: a browser, a
 * signed-in session, and a page that has really rendered.
 *
 * It lives here because a tool that fails to sign in does not fail: it measures the login
 * form under forty route names and reports nothing wrong. So this is written once.
 */
import { createRequire } from 'node:module';
import { ACCOUNT_CATEGORIES } from '../../packages/shared/dist/index.js';

// Playwright belongs to the web workspace (`@playwright/test`, the same import
// apps/web/scripts/screenshots.mjs uses). Resolved from there rather than from here so
// the tools need no dependencies of their own, and so it still resolves when the repo is
// mounted read-only inside the Playwright image.
const requireFromWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url));
export const { chromium } = requireFromWeb('@playwright/test');

/** Thrown when the session is gone. It stops a run rather than being reported. */
export class SessionLost extends Error {}

/**
 * What the page says about being still busy. Read repeatedly until it says nothing.
 *
 * The skeletons are `ui.tsx`'s `Skeleton`/`CardSkeleton` (the `.skeleton` class) and they
 * are what the route-level `Suspense` and every loading query draw. `aria-busy` and a
 * visible "Chargement" cover the ones that show a word instead.
 */
function readinessProbe() {
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const skeletons = [...document.querySelectorAll('.skeleton')].filter(shown).length;
  const busy = [...document.querySelectorAll('[aria-busy="true"]')].filter(shown).length;
  const loadingWords = [...document.querySelectorAll('body *')].filter((el) => {
    if (el.children.length > 0 || !shown(el)) return false;
    return /^(chargement|loading)\b/i.test((el.textContent || '').trim());
  }).length;
  // The route's error boundary (components/ErrorBoundary.tsx), which is what a failed
  // lazy chunk or a thrown query renders. It has text and no skeleton, so every other
  // signal above calls it content: this is the one that tells it apart. Matched on the
  // title in both shipped languages, since the account's stored preference decides which
  // one the browser gets.
  const BROKEN = ['Une erreur est survenue', 'Something went wrong'];
  const broken = [...document.querySelectorAll('body *')].some(
    (el) => el.children.length === 0 && shown(el) && BROKEN.includes((el.textContent || '').trim()),
  );

  const main = document.querySelector('main');
  return {
    skeletons,
    busy,
    loadingWords,
    broken,
    // Length of the text a reader can actually see, which is what has to stop changing.
    text: main ? (main.innerText || '').trim().length : 0,
  };
}

/**
 * Waits until the route shows content, and says why it gave up when it does not.
 *
 * Three conditions: nothing on screen still announces itself as loading, the route's error
 * boundary is not the thing on screen, and the visible text has stopped changing between
 * two reads. The last one is what stops a tool from measuring the first frame after a
 * skeleton disappears, while rows are still being appended.
 *
 * The error boundary earns its own condition because it is the one failure that looks like
 * success from the outside. A stale bundle serves its document with HTTP 200 and its
 * chunk fails to import, so `curl` says the page is fine, React draws "Une erreur est
 * survenue", and everything else here reads that as a short page with real text. Measuring
 * it would report a clean route whose content never existed.
 *
 * Returns `{ ready: true }` or `{ ready: false, why }`. A `why` is a fact about a page
 * that was never seen, and a report prints those separately: counting an unseen page as
 * clean is the failure this whole function exists to prevent.
 */
export async function waitForContent(page, timeout) {
  const deadline = Date.now() + timeout;
  let previous = -1;
  let last = null;
  while (Date.now() < deadline) {
    const probe = await page.evaluate(readinessProbe).catch(() => null);
    if (probe) {
      last = probe;
      // Broken is terminal: waiting longer cannot un-fail an import.
      if (probe.broken) {
        return { ready: false, why: "the route's error boundary is on screen" };
      }
      const quiet = probe.skeletons === 0 && probe.busy === 0 && probe.loadingWords === 0;
      if (quiet && probe.text > 20 && probe.text === previous) return { ready: true };
      previous = probe.text;
    }
    await page.waitForTimeout(250);
  }
  if (!last) return { ready: false, why: 'the page never answered' };
  const reasons = [];
  if (last.skeletons) reasons.push(`${last.skeletons} skeleton(s) still on screen`);
  if (last.busy) reasons.push(`${last.busy} aria-busy region(s)`);
  if (last.loadingWords) reasons.push(`${last.loadingWords} "Chargement" placeholder(s)`);
  if (last.text <= 20) reasons.push(`<main> holds ${last.text} characters`);
  if (!reasons.length) reasons.push(`its text never settled (${last.text} characters)`);
  return { ready: false, why: reasons.join(', ') };
}

/**
 * Signs in once as the seeded demo visitor and returns the storage state.
 *
 * Once, not per viewport or per palette: signing in again at every width is a form to
 * walk and a session to prove for nothing. Not the rate limiter, which this note used to
 * name: neither `/auth/config` nor `/auth/demo` carries a tier decorator, so both sit in
 * the generous global budget of `apps/api/src/common/throttling.ts` -- 300 a minute, per
 * route and per address -- and a sweep's two dozen sign-ins never come near it. The run
 * that re-examined this on 2026-09-21 found not one 429 in the API log either, and by
 * then the wrong name had cost an investigation: "the sign-in screen goes mute" has two
 * causes, and the limit is neither. One is the demo button below, which does not exist until
 * `GET /auth/config` has answered. The other is the browser losing the dev server
 * mid-load (`net::ERR_NETWORK_CHANGED` on modules Vite was still serving), which leaves
 * `Login.tsx` unmounted and nothing on the page for any wait here to find.
 *
 * Every step here is an assertion, because a run that failed to sign in does not fail:
 * it measures the login form under every route name and reports nothing wrong. Choosing the
 * path with `if (await demo.count())` immediately after `networkidle` cannot do it: the demo
 * button only exists once `GET /auth/config` has answered, so the count is sometimes 0 and
 * the click never happens. Intermittently, which is the worst kind: a run that measures real
 * pages and a run that measures the login form print the same shape of report, and the only
 * tell is that every page comes back exactly as tall as the viewport with "Mot de passe
 * oublié ?" among its small targets.
 *
 * So the button is waited for rather than counted, and the session is then proved against
 * the API instead of inferred from the URL: a URL leaving /connexion says React routed,
 * not that a cookie works, and it lands before React commits anyway.
 */
export async function signInOnce(browser, base) {
  const context = await browser.newContext({ locale: 'fr-FR' });
  try {
    const page = await context.newPage();
    await page.goto(`${base}/connexion`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const demo = page.getByRole('button', { name: /d[ée]mo/i }).first();
    const offered = await demo.waitFor({ state: 'visible', timeout: 15_000 }).then(
      () => true,
      () => false,
    );
    if (offered) {
      await demo.click();
    } else {
      // No demo button after waiting for it: this instance was started without
      // DEMO_SEED_ENABLED, so sign in with credentials. Addressed by id, because
      // `getByLabel` matches nothing here (the label is "Email ou nom d'utilisateur") and
      // the password field holds a reveal button carrying an aria-label of its own.
      await page.locator('#identifier').fill(process.env.BADLEN_USER ?? 'demo');
      await page.locator('#password').fill(process.env.BADLEN_PASSWORD ?? 'demo');
      await page
        .getByRole('button', { name: /se connecter/i })
        .first()
        .click();
    }
    await page
      .waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30_000 })
      .catch(() => {});
    const me = await page.request.get(`${base}/api/auth/me`);
    if (!me.ok()) {
      throw new SessionLost(
        `sign-in failed: GET /api/auth/me answered HTTP ${me.status()} after ` +
          `${offered ? 'clicking the demo button' : 'submitting credentials'}, and the ` +
          `browser is on ${page.url()}. Refusing to measure: every page would be the ` +
          `login form, reported under another name.`,
      );
    }
    return await context.storageState();
  } finally {
    await context.close();
  }
}

/* ---------------------------------------------------------------- the routes -- */

/**
 * The routes, as the paths in `apps/web/src/App.tsx` list them, minus the redirects.
 *
 * `/patrimoine` is deliberately only the entry point: its categories, its tabs and its
 * accounts carry ids that belong to the seeded database and cannot be written down here,
 * so they are discovered by following links (see `discoverRoutes`). That screen is where
 * the loading-skeleton bug in `responsive.mjs`'s header was caught, which is exactly why
 * it is reached rather than skipped.
 *
 * `/immobilier` is not written here either, for the same reason and although it is a
 * static path: it is one of those categories, and it is reached by following the link the
 * sidebar draws to it.
 *
 * `/comptes`, `/comptes-v2`, `/positions` and `/transactions` were four addresses of this
 * section and none of them exists any more: the two lists that had pages of their own are
 * its `/lignes` and `/operations` tabs. They are reached the way every other page of the
 * section is, by following the links (see `discoverRoutes`), which is also what keeps this
 * list from naming a screen twice.
 */
export const STATIC_ROUTES = [
  '',
  'conseils',
  'objectifs',
  'objectifs/matelas',
  'patrimoine',
  'ajouter',
  'budget',
  'evolution',
  'performance',
  'frais',
  'projections',
  'progression',
  'apprendre',
  'apprendre/concepts',
  'apprendre/pyramide',
  // The eight tools, one address each: `/outils/:slug` is a single route in App.tsx
  // and every slug draws a different page, most of them around a chart of their own, so
  // a slug missing from this list is a page in no sweep at all. The slugs are
  // `components/tools/registry.tsx` and stay French.
  'outils',
  'outils/simulateur-patrimoine',
  'outils/interets-composes',
  'outils/objectif-epargne',
  'outils/monte-carlo',
  'outils/pret-immobilier',
  'outils/budget-mensuel',
  'outils/erosion-monetaire',
  'outils/regle-72',
  'reglages',
  'reglages/apparence',
  'reglages/securite',
  'reglages/acces',
  'reglages/donnees',
  'reglages/categories',
  'reglages/apropos',
];

/**
 * The three screens a reader sees before there is a session, and the only ones a sweep
 * can measure without one.
 *
 * They are apart from `STATIC_ROUTES` because they are each other's opposite: a signed-in
 * browser is sent away from `/connexion` by the page itself, and a signed-out one is sent
 * *to* it from everything above. So a run measures one list or the other, never both, and
 * a sweep that signs in the way `signInOnce` does has never measured any of these.
 *
 * `/reinitialiser` draws its form before the token is checked, so any string gets the
 * screen; `capture-password-screens.mjs` reaches it the same way.
 */
export const PUBLIC_ROUTES = ['connexion', 'mot-de-passe-oublie', 'reinitialiser?token=sweep'];

/**
 * The first segments of the wealth section's pages other than its home, which sits at
 * /patrimoine while each of its pages sits at the root under its own word: every category,
 * and the two readings crossing the envelopes. The categories are the shared package's own
 * list, as `ACCOUNTS_SECTIONS` in the web app reads them, so a category added there is
 * walked without this file being edited.
 */
const SECTION_WORDS = [...ACCOUNT_CATEGORIES, 'operations', 'lignes'];

/** The links a page offers into the wealth section, once it has really rendered. */
async function linksUnderAccounts(page, base, from, timeout) {
  await page.goto(`${base}${from}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  const { ready } = await waitForContent(page, timeout);
  if (!ready) return [];
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')),
  );
  return hrefs.filter((href) => SECTION_WORDS.includes(href.split(/[/?#]/)[1] ?? ''));
}

/**
 * The addresses of the wealth section that only the seeded data knows: every category,
 * the tabs of the first one, and the first account of each.
 *
 * Followed rather than written down because they carry account ids. One account per
 * category on purpose: walking breadth-first from the landing page comes back with three
 * accounts of the same category and none of the one holding lines.
 *
 * Bounded to `limit` addresses: this is a sweep, not a crawl.
 *
 * Returning nothing is a fact worth printing, and the caller prints it: a walk aimed at an
 * address that has become a redirect comes back with zero addresses, and no category, no tab
 * and no account is then measured at all. A sweep that visits fewer pages than it believes
 * prints exactly the same clean report as one that visited them all.
 */
export async function discoverRoutes(page, base, { timeout = 20_000, limit = 20 } = {}) {
  const isAccount = (href) => href.includes('/compte/');
  const landing = await linksUnderAccounts(page, base, '/patrimoine', timeout);
  const categories = [...new Set(landing.filter((href) => !isAccount(href)))];
  const found = [...categories];
  for (const [index, category] of categories.entries()) {
    if (found.length >= limit) break;
    const links = await linksUnderAccounts(page, base, category, timeout);
    // The other tabs of one category are worth visiting once; visiting them for all
    // seven would be seven times the same screen with a different total in it.
    const tabs = index === 0 ? links.filter((h) => !isAccount(h) && !found.includes(h)) : [];
    const account = links.find(isAccount);
    for (const href of [...tabs, ...(account ? [account] : [])]) {
      if (!found.includes(href) && found.length < limit) found.push(href);
    }
  }
  return found.map((href) => href.replace(/^\//, ''));
}
