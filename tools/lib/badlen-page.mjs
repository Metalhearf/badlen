/**
 * What every tool in this directory needs before it can measure anything: a browser, a
 * signed-in session, and a page that has really rendered. Written once, because a tool
 * that fails to sign in does not fail: it measures the login form under every route name.
 */
import { createRequire } from 'node:module';
import { ACCOUNT_CATEGORIES } from '../../packages/shared/dist/index.js';

// Playwright belongs to the web workspace; resolved from there so the tools need no
// dependencies and it resolves with the repo mounted read-only in the Playwright image.
const requireFromWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url));
export const { chromium } = requireFromWeb('@playwright/test');

/** Thrown when the session is gone. It stops a run rather than being reported. */
export class SessionLost extends Error {}

/**
 * What the page says about being still busy: `.skeleton` (`ui.tsx`), `aria-busy`, and a
 * visible "Chargement". Read until it says nothing.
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
  // The route's error boundary (components/ErrorBoundary.tsx) has text and no skeleton, so
  // only its title, in both languages, tells it from content.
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
    text: main ? (main.innerText || '').trim().length : 0,
  };
}

/**
 * Waits until the route shows content, and says why it gave up when it does not: nothing
 * announces loading, the error boundary is not on screen, and the visible text has stopped
 * changing between two reads (rows are still appended after a skeleton goes).
 *
 * The error boundary is the failure that looks like success: a stale bundle answers 200,
 * its chunk fails, and React draws "Une erreur est survenue".
 *
 * Returns `{ ready: true }` or `{ ready: false, why }`; a report prints unseen pages
 * apart, never as clean.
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
    // The sampling interval of the condition above, not a bet on how long a page takes.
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
 * Two painted frames: every wait here is paced in frames, not milliseconds, which are a
 * bet on the machine. The watchdog keeps a frame callback that never fires from hanging.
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
 * What the page looks like to a measurement, folded into one string: running animations,
 * the SVG hashed (recharts animates paths on its own timer, unseen by `getAnimations`),
 * and the text and height.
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
 * Waits until the page has stopped drawing: two readings a painted frame apart that agree,
 * nothing animating, up to the ceiling. `false` means still moving at the ceiling, and the
 * caller measures anyway.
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
 * Opens a route, and refuses to go on when the app sent the browser back to /connexion:
 * measuring the login form under this route's name would report no defect.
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
 * Signs in once as the seeded demo visitor and returns the storage state. Not the rate
 * limiter's concern: these routes sit in the 300-a-minute global tier. A mute sign-in
 * screen means the demo button, which waits on `GET /auth/config`, or a dev server lost
 * mid-load.
 *
 * Every step asserts: the button is waited for, never counted (it appears only once the
 * config answered), and the session is proved against the API, not inferred from a URL
 * that changes before React commits.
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
      // No demo button: credentials, addressed by id, since `getByLabel` matches nothing
      // here and the password field carries a reveal button with its own aria-label.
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
 * Every address the sweeps walk, from the inventory the end-to-end suite reads
 * (`apps/web/e2e/routes.ts`, which parses App.tsx and fails on an unwalked route). What
 * carries an account id is followed by `discoverRoutes`.
 */
const inventory = await import('../../apps/web/e2e/routes.ts');

/** The paths as the tools spell them: relative, since every caller writes `${BASE}/${r}`. */
const relative = (routes) => routes.map((route) => route.replace(/^\//, ''));

/** What `ROUTES` was set to, leading slash dropped: `${BASE}//patrimoine` is the 404 page. */
export const routesFromEnv = (value) => {
  // Emptiness first, or `/`, the Synthèse, is dropped with its slash.
  if (!value) return null;
  const routes = value.split(',').map((route) => route.trim());
  return relative(routes.filter(Boolean));
};

/** Everything behind the sign-in, the 404 page included. */
export const STATIC_ROUTES = relative(inventory.APP_ROUTES);

/**
 * The three screens a reader sees before there is a session. Apart from `STATIC_ROUTES`:
 * a signed-in browser is sent away from them, so a run measures one list or the other.
 */
export const PUBLIC_ROUTES = relative(inventory.PUBLIC_ROUTES);

/**
 * The first segments of the wealth section's pages other than /patrimoine: every category,
 * from the shared package, and the two cross-envelope readings.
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
 * The addresses of the wealth section only the seeded data knows: one account per
 * category (breadth-first would bring three of one category), and links App.tsx does not
 * declare. At most `limit`. An empty answer is printed by the caller: a walk aimed at a
 * redirect measures nothing and still reports clean.
 */
export async function discoverRoutes(page, base, { timeout = 20_000, limit = 20 } = {}) {
  const isAccount = (href) => href.includes('/compte/');
  const landing = await linksUnderAccounts(page, base, '/patrimoine', timeout);
  const categories = [...new Set(landing.filter((href) => !isAccount(href)))];
  const found = [...categories];
  for (const [index, category] of categories.entries()) {
    if (found.length >= limit) break;
    const links = await linksUnderAccounts(page, base, category, timeout);
    // The other tabs once, not for all seven categories.
    const tabs = index === 0 ? links.filter((h) => !isAccount(h) && !found.includes(h)) : [];
    const account = links.find(isAccount);
    for (const href of [...tabs, ...(account ? [account] : [])]) {
      if (!found.includes(href) && found.length < limit) found.push(href);
    }
  }
  // Only what `STATIC_ROUTES` cannot name, so the walk reports what it alone found.
  const known = new Set(STATIC_ROUTES);
  return found.map((href) => href.replace(/^\//, '')).filter((route) => !known.has(route));
}
