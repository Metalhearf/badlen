/**
 * What the Transactions page costs, at several volumes, in a real browser.
 *
 * The page is paginated (`TRANSACTIONS_PAGE_SIZE`, 200 rows) and its list lives in a
 * scrolling window, so its cost is a function of how many times the reader has asked
 * for more. This walks that ladder and reports, at each rung: how many elements the
 * document holds and how many of them are `<option>`, the JS heap, the listener count,
 * the layout and recalc the browser has spent since load, how long "load the next ones"
 * takes to put rows on screen, the frame times of a scroll through the window, and what
 * a whole-list re-render costs (opening one row's note changes parent state, and no row
 * is memoised, so React walks every row).
 *
 * This is NOT part of `pnpm test`. It needs a live instance, a browser and minutes.
 * See tools/README.md for the recipe, the inflated database included.
 *
 * ## Measure here, never in jsdom
 *
 * jsdom does no layout and no paint, and `useNarrowerThan` reads a measured width of
 * zero as "not narrow", so a test always sees the table and never the record list. Every
 * number this file prints is one jsdom cannot produce.
 *
 * ## Read the ratios, not the milliseconds
 *
 * This repo's machine has two cores and is rarely idle. Absolute durations move by a
 * third between two runs at different loads, so a figure here is a ceiling and a
 * comparison is only worth its name when both sides were taken back to back in the same
 * window. Two runs of the same build are the cheapest way to see that dispersion, and
 * the scroll numbers need it most: measured on 2026-08-15 at 5 200 rows, the same build
 * gave p50 32,8 ms then 40,1 ms.
 *
 * ## What it has been used to settle
 *
 * That the category picker's option list was 81,6 % of the document (556 400 elements of
 * 681 616 at 5 200 rows) and that mounting it only when the reader reaches for the box
 * takes the page to 135 616 elements; and that this does nothing for scrolling, which is
 * the one grandeur only virtualising the list would reach.
 */
import { createRequire } from 'node:module';

// Playwright belongs to the web workspace, as tools/responsive.mjs resolves it: no
// dependency of this file's own, and it still resolves with the repo mounted read-only
// inside the Playwright image.
const requireFromWeb = createRequire(new URL('../apps/web/package.json', import.meta.url));
const { chromium } = requireFromWeb('@playwright/test');

/** The instance to measure. Always given from outside; there is no address in here. */
const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
/** The rungs, counted in pages of 200 already loaded. One click each between them. */
const STEPS = (process.env.STEPS ?? '1,3,5,13,26').split(',').map(Number);

/** The button that asks for the next page, whichever of the two shapes is drawn. */
const moreButton = (page) => page.locator('button', { hasText: /Charger|plus|more/i }).last();

/** Rows on screen, table and record list together. */
const rowCount = (page) =>
  page.evaluate(() => document.querySelectorAll('tbody tr, ul[aria-label] > li').length);

/**
 * Signs in and proves it, the way the responsive sweep does: a session that is not
 * really there would make every number below a measure of the login form, which is a
 * cheap page and would read as an excellent result.
 */
async function signIn(page) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  // Addressed by id: `getByLabel` matches nothing here, the label being "Email ou nom
  // d'utilisateur" and the password field carrying a reveal button of its own.
  await page.locator('#identifier').fill(process.env.BADLEN_USER ?? 'demo');
  await page.locator('#password').fill(process.env.BADLEN_PASSWORD ?? 'demo');
  await page.locator('button[type="submit"]').first().click();
  await page
    .waitForURL((url) => !url.pathname.startsWith('/connexion'), { timeout: 30_000 })
    .catch(() => {});
  const me = await page.request.get(`${BASE}/api/auth/me`);
  if (!me.ok()) {
    throw new Error(
      `sign-in failed: GET /api/auth/me answered HTTP ${me.status()} and the browser is ` +
        `on ${page.url()}. Refusing to measure: the numbers would be the login form's.`,
    );
  }
}

/** The composition of the document, and what the browser has spent drawing it. */
async function snapshot(page, cdp) {
  const dom = await page.evaluate(() => ({
    elements: document.getElementsByTagName('*').length,
    nodes: (() => {
      let n = 0;
      const walk = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ALL);
      while (walk.nextNode()) n++;
      return n;
    })(),
    rows: document.querySelectorAll('tbody tr, ul[aria-label] > li').length,
    selects: document.querySelectorAll('select').length,
    options: document.querySelectorAll('option').length,
  }));
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  return {
    ...dom,
    optionsPerSelect: dom.selects ? Math.round(dom.options / dom.selects) : 0,
    heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1),
    listeners: m.JSEventListeners,
    layoutMs: Math.round(m.LayoutDuration * 1000),
    recalcMs: Math.round(m.RecalcStyleDuration * 1000),
  };
}

/**
 * Frame times through the list's own scroller, not the document's: the list lives in a
 * `max-h-[32rem]` window and the page around it barely moves.
 */
const scrollCost = (page) =>
  page.evaluate(async () => {
    const box =
      document.querySelector('.max-h-\\[32rem\\]') ??
      document.querySelector('[class*="overflow-auto"], [class*="overflow-y-auto"]');
    if (!box) return { note: 'no scroller found' };
    box.scrollTop = 0;
    const frames = [];
    let last = performance.now();
    await new Promise((done) => {
      let i = 0;
      const step = () => {
        const now = performance.now();
        frames.push(now - last);
        last = now;
        box.scrollTop += 400;
        if (++i < 60) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
    // The first interval is the wait for the first frame, not a frame.
    frames.shift();
    const sorted = [...frames].sort((a, b) => a - b);
    return {
      p50: +sorted[Math.floor(sorted.length / 2)].toFixed(1),
      p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
      over50: frames.filter((f) => f > 50).length,
      frames: frames.length,
    };
  });

/**
 * A whole-list re-render, from the click to the frame that carries it. Opening a note
 * changes state on the page rather than on the row, and no row is memoised.
 */
const reRenderCost = (page) =>
  page.evaluate(async () => {
    const btn = document.querySelector('button[aria-label*="note" i], button[title*="note" i]');
    if (!btn) return { note: 'no note button' };
    const t0 = performance.now();
    btn.click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { ms: Math.round(performance.now() - t0), opened: !!document.querySelector('textarea') };
  });

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: ['--js-flags=--expose-gc'],
  });
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    locale: 'fr-FR',
  });
  const page = await context.newPage();
  const complaints = [];
  page.on('pageerror', (e) => complaints.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && complaints.push(`console: ${m.text()}`));

  try {
    await signIn(page);
    await page.goto(`${BASE}/transactions`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    // A real row, not the network: the list arrives through react-query, which answers
    // after the load event.
    await page.waitForFunction(
      () => document.querySelectorAll('tbody tr, ul[aria-label] > li').length > 50,
      { timeout: 30_000 },
    );

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    console.log(`# ${BASE} at ${WIDTH}x${HEIGHT}, rungs ${STEPS.join(',')}`);
    console.log(
      'rows\telements\toptions\t/select\theapMB\tlisteners\tlayoutMs\trecalcMs\tclickMs\tscroll p50/p95/>50ms',
    );

    let pages = 1;
    let clickMs = null;
    for (const rung of STEPS) {
      while (pages < rung) {
        const before = await rowCount(page);
        const button = moreButton(page);
        if ((await button.count()) === 0) break;
        const t0 = Date.now();
        await button.click();
        await page
          .waitForFunction(
            (n) => document.querySelectorAll('tbody tr, ul[aria-label] > li').length > n,
            before,
            { timeout: 120_000 },
          )
          .catch(() => {});
        clickMs = Date.now() - t0;
        pages++;
      }
      if (pages < rung) {
        console.log(`# out of rows before rung ${rung}: fewer than ${rung * 200} in the database`);
        break;
      }
      const snap = await snapshot(page, cdp);
      const scroll = await scrollCost(page);
      console.log(
        [
          snap.rows,
          snap.elements,
          snap.options,
          snap.optionsPerSelect,
          snap.heapMB,
          snap.listeners,
          snap.layoutMs,
          snap.recalcMs,
          clickMs ?? '-',
          scroll.note ?? `${scroll.p50}/${scroll.p95}/${scroll.over50} of ${scroll.frames}`,
        ].join('\t'),
      );
    }

    const reRender = await reRenderCost(page);
    console.log(`# whole-list re-render (opening one note): ${JSON.stringify(reRender)}`);
    console.log(`# the page complained: ${complaints.length ? complaints.join(' | ') : 'nothing'}`);
  } finally {
    await browser.close();
  }
}

await main();
