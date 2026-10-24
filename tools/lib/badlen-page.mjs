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
    // The one wait in this directory that stays a number: this is the sampling interval
    // of the condition above, not a bet on how long a page takes. Rows are appended over
    // hundreds of milliseconds, and two readings a frame apart would call that still.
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
 * Two painted frames, which is what "after the browser has drawn it" means here.
 *
 * Every wait in this directory is paced with this rather than with a number of
 * milliseconds: a millisecond is a bet on the machine, and a loaded runner loses it while
 * a fast one pays for it. The watchdog is there because a frame callback that never fires
 * would hang the run rather than fail it, which is the one thing worse than a stale read.
 */
export function nextPainted(page) {
  return page
    .evaluate(
      () =>
        new Promise((resolve) => {
          const done = () => resolve();
          requestAnimationFrame(() => requestAnimationFrame(done));
          setTimeout(done, 250);
        }),
    )
    .catch(() => {});
}

/**
 * What the page looks like to a measurement, folded into one string.
 *
 * The three things that move after a route says it is ready: a running animation, a chart
 * being interpolated, and rows still being appended. Recharts is the reason the SVG is
 * hashed rather than counted: it animates the `d` of a path frame by frame with its own
 * timer, so `getAnimations` never hears about it and the element count never changes.
 */
function stillnessProbe() {
  let mark = '';
  for (const svg of document.querySelectorAll('svg')) mark += svg.innerHTML;
  let hash = 0;
  for (let i = 0; i < mark.length; i++) hash = (hash * 31 + mark.charCodeAt(i)) | 0;
  const main = document.querySelector('main');
  const running = document.getAnimations().filter((a) => a.playState === 'running').length;
  return [
    running,
    hash,
    mark.length,
    main ? main.innerText.length : 0,
    document.body.scrollHeight,
  ].join('|');
}

/**
 * Waits until the page has stopped drawing, and says whether it did.
 *
 * Two readings a painted frame apart that agree, with nothing animating: the condition a
 * fixed wait can only stand in for. A still page answers in about two frames instead of
 * the third of a second the largest of those waits spent, and a page that is still moving
 * is given the whole ceiling rather than a guess that expires first.
 *
 * `false` is not a failure to report: it means the ceiling was reached with something
 * still moving, and the caller measures anyway, exactly as it did when the wait was a
 * number.
 */
export async function waitForStillness(page, { timeout = 4_000 } = {}) {
  const deadline = Date.now() + timeout;
  let previous = null;
  while (Date.now() < deadline) {
    const now = await page.evaluate(stillnessProbe).catch(() => null);
    if (now !== null && now === previous) return true;
    previous = now;
    await nextPainted(page);
  }
  return false;
}

/**
 * Opens a route, and refuses to go on when the app sent the browser back to /connexion.
 *
 * The session can go while a run is in flight (an expired cookie, an API restart: not the
 * rate limiter, whose 429 the app never reads as a sign-out), and the app answers that by
 * routing to the sign-in screen. Measuring it would file the login form under this
 * route's name and report no defect, so a run stops here loudly instead of quietly
 * measuring the wrong page under every name it walks.
 */
export async function openRoute(
  page,
  base,
  route,
  { refusing, where = `/${route}`, guard = true } = {},
) {
  await page.goto(`${base}/${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  if (guard && new URL(page.url()).pathname.startsWith('/connexion')) {
    throw new SessionLost(
      `${where} sent the browser to /connexion: the session is gone. ` +
        `Stopping rather than ${refusing}.`,
    );
  }
}

/**
 * Signs in once as the seeded demo visitor and returns the storage state.
 *
 * Once, not per viewport or per palette: signing in again at every width is a form to
 * walk and a session to prove for nothing. Not the rate limiter: neither `/auth/config`
 * nor `/auth/demo` carries a tier decorator, so both sit in the generous global budget of
 * `apps/api/src/common/throttling.ts`, 300 a minute per route and per address, and a
 * sweep's two dozen sign-ins never come near it. Naming the limit here costs an
 * investigation, because "the sign-in screen goes mute" has two causes and the limit is
 * neither. One is the demo button below, which does not exist until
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

/* ---------------------------------------------------------------- the routes, */

/**
 * Every address the sweeps walk, read from the same inventory the end-to-end suite reads.
 *
 * A fourth hand-written route list is a fourth list that does not follow: the categories,
 * the tabs, the course chapters, the glossary and the administration tab can all ship
 * without entering it, and a sweep then prints a clean report having measured none of
 * them. `apps/web/e2e/routes.ts` parses App.tsx instead, and
 * its `coverageGaps` fails a test when a route reaches neither a walk nor a written reason.
 *
 * Node strips the types on import, so a `.ts` module is read here without a build step.
 *
 * What the inventory cannot name is what carries an account id, and that is what
 * `discoverRoutes` follows links for.
 */
const inventory = await import('../../apps/web/e2e/routes.ts');

/** The paths as the tools spell them: relative, since every caller writes `${BASE}/${r}`. */
const relative = (routes) => routes.map((route) => route.replace(/^\//, ''));

/**
 * What `ROUTES` was set to, spelled the way the default lists are. The leading slash is
 * what one copies from the address bar, and `${BASE}//patrimoine` is the 404 page.
 */
export const routesFromEnv = (value) => {
  // Emptiness is asked before the slash goes, or `/`, the Synthèse, is dropped with it.
  if (!value) return null;
  const routes = value.split(',').map((route) => route.trim());
  return relative(routes.filter(Boolean));
};

/** Everything behind the sign-in, the 404 page included. */
export const STATIC_ROUTES = relative(inventory.APP_ROUTES);

/**
 * The three screens a reader sees before there is a session, and the only ones a sweep
 * can measure without one.
 *
 * They are apart from `STATIC_ROUTES` because they are each other's opposite: a signed-in
 * browser is sent away from `/connexion` by the page itself, and a signed-out one is sent
 * *to* it from everything above. So a run measures one list or the other, never both, and
 * a sweep that signs in the way `signInOnce` does has never measured any of these.
 */
export const PUBLIC_ROUTES = relative(inventory.PUBLIC_ROUTES);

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
 * The addresses of the wealth section that only the seeded data knows: one account per
 * category, and anything else the links lead to that App.tsx does not declare.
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
  // Only what `STATIC_ROUTES` cannot name: the categories and their tabs are declared in
  // App.tsx and already walked, so reporting them again would say a sweep discovered
  // addresses it was going to visit anyway, and hide the one thing this walk is for.
  const known = new Set(STATIC_ROUTES);
  return found.map((href) => href.replace(/^\//, '')).filter((route) => !known.has(route));
}
