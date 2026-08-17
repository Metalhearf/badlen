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
 * `PHASE` chooses between three passes, because a reader waits on three different things
 * and they do not answer to the same variable: `ladder` for scrolling, which follows the
 * rows on screen; `load` for the wait before there are any, which follows the rows in the
 * database; `interact` for a search and a filter, which have one half of each.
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
 * window. Every rung is therefore scrolled `PASSES` times and the report carries the
 * spread of those passes next to the middle one: a figure whose spread covers the effect
 * you are looking for is a figure to throw away.
 *
 * ## The scroll number is CPU time, not a frame time
 *
 * A frame interval measured in a headless browser is a multiple of one 16,7 ms vsync tick
 * and says nothing finer. The column that carries the signal is `cpuMs/frame`, the
 * renderer main thread's own CPU time per frame of scrolling, which is not quantised.
 * See `scrollCost` for why, and `tools/README.md` for the calibration.
 *
 * ## What it has been used to settle
 *
 * That the category picker's option list was 81,6 % of the document (556 400 elements of
 * 681 616 at 5 200 rows) and that mounting it only when the reader reaches for the box
 * takes the page to 135 616 elements; and that this does nothing for scrolling, which is
 * the one grandeur only virtualising the list would reach.
 *
 * Then, on 2026-08-17, at how many rows this page becomes unpleasant and whether the reader
 * gets there: the frame budget of a 60 Hz display is spent at 3 100 rows on screen, which is
 * fifteen clicks, and nothing but those clicks takes anyone there, a reload and a search and
 * a filter all answering with 200 rows. The gestures that freeze the page are not the
 * scroll: at the owner's full list a search costs 2,6 s of which 0,12 s is the server, and
 * opening one note 1,5 s. See section 32 of the project notes.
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
/**
 * Which pass to run.
 *
 * `ladder` walks the rungs and measures scrolling, which is the page's cost once it is
 * there. `load` measures the wait before it is there at all. `interact` measures the two
 * gestures that make a reader wait on purpose, a search and a filter. They are separate
 * passes because they answer to different variables: scrolling to the rows on screen, the
 * load and the server half of a search to the rows in the database.
 */
const PHASE = process.env.PHASE ?? 'ladder';
/** Climbs per rung in the `interact` pass. Each one is a fresh page and all its clicks. */
const REPEATS = Number(process.env.REPEATS ?? 3);
/**
 * The words a search looks for, in order. The first is the one measured from a full rung;
 * the rest are measured from the 200 rows a filtered list holds, which is the same gesture
 * with the teardown taken out. They have to differ: react-query keys by the filters, so
 * the same word twice is answered from memory and measures nothing.
 */
const TERMS = (process.env.TERMS ?? 'carrefour,monoprix,amazon,decathlon,uniqlo,fnac').split(',');
/** How many scroll passes each rung gets. One pass of this bench is not a number. */
const PASSES = Number(process.env.PASSES ?? 5);
/** Frames per pass. */
const TICKS = Number(process.env.TICKS ?? 60);
/**
 * Lifts Chromium's 60 Hz cap so frame intervals stop being multiples of 16,7 ms. Off by
 * default: the CPU-per-frame counter needs no such help, and a browser without a vsync is
 * not the browser the reader has.
 */
const UNTHROTTLED = process.env.UNTHROTTLED === '1';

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
  const m = await counters(cdp);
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
 * Drives the list's own scroller, not the document's: the list lives in a `max-h-[32rem]`
 * window and the page around it barely moves. Returns the wall-clock interval of every
 * frame, which on a headless browser is a multiple of one vsync tick and therefore only
 * says how many ticks a frame took, never how much work it held.
 */
const drive = (page, ticks) =>
  page.evaluate(async (ticks) => {
    const box =
      document.querySelector('.max-h-\\[32rem\\]') ??
      document.querySelector('[class*="overflow-auto"], [class*="overflow-y-auto"]');
    if (!box) return null;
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
        if (++i < ticks) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
    // The first interval is the wait for the first frame, not a frame.
    frames.shift();
    return frames;
  }, ticks);

/**
 * What one scroll frame costs the main thread, in CPU milliseconds.
 *
 * ## Why not the frame times
 *
 * Headless Chromium paces `requestAnimationFrame` off a simulated 60 Hz vsync, so every
 * interval it reports is a multiple of 16,7 ms. A trivial scroller reads p50 16,7 ms on
 * five passes out of five: that is the ruler, not the page. A median of frame intervals
 * cannot resolve anything finer than one tick, which is why the same build read 32,8 ms
 * then 40,1 ms at 5 200 rows and neither number meant anything.
 *
 * `Performance.getMetrics` counters are not quantised. `ThreadTime` is the renderer main
 * thread's own CPU time, in seconds with microsecond resolution; its delta across a drive
 * of `ticks` frames, divided by the frames, is the work one frame of scrolling costs. It
 * compares straight to the 16,7 ms a 60 Hz display gives a frame, and it is additive, so
 * `LayoutDuration` and `RecalcStyleDuration` say which part of it is which.
 *
 * The frame intervals are still reported, read as ticks rather than as milliseconds:
 * `ticks` counts how many vsync intervals the whole drive consumed for the frames it got,
 * so 1,0 means the scroller kept up and 2,0 means it delivered every other frame.
 */
async function scrollCost(page, cdp, ticks) {
  const before = await counters(cdp);
  const frames = await drive(page, ticks);
  const after = await counters(cdp);
  if (!frames) return { note: 'no scroller found' };
  const n = frames.length;
  const per = (name) => +(((after[name] - before[name]) * 1000) / n).toFixed(2);
  const elapsed = frames.reduce((a, b) => a + b, 0);
  const sorted = [...frames].sort((a, b) => a - b);
  return {
    frames: n,
    /** Main thread CPU per frame, the number that is not quantised. */
    cpuMs: per('ThreadTime'),
    layoutMs: per('LayoutDuration'),
    recalcMs: per('RecalcStyleDuration'),
    scriptMs: per('ScriptDuration'),
    layouts: +((after.LayoutCount - before.LayoutCount) / n).toFixed(2),
    /** Vsync intervals consumed per frame delivered. 1,0 is "kept up". */
    ticksPerFrame: +(elapsed / n / 16.667).toFixed(2),
    p50Ms: +sorted[Math.floor(n / 2)].toFixed(1),
    p95Ms: +sorted[Math.floor(n * 0.95)].toFixed(1),
  };
}

/** The raw CDP counters, by name, as seconds and counts. */
async function counters(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map((x) => [x.name, x.value]));
}

/** The middle value and the spread of a set of passes, so no single pass is a verdict. */
function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return {
    median: +median.toFixed(2),
    min: +sorted[0].toFixed(2),
    max: +sorted[sorted.length - 1].toFixed(2),
    range: +(sorted[sorted.length - 1] - sorted[0]).toFixed(2),
  };
}

/**
 * Loads /transactions and waits for the list, stamping two moments in page time: the
 * first row, and the whole first page of 200.
 *
 * Page time's zero is the navigation, so what comes back is the reader's own wait and not
 * this file's round trips. `commit` and not `load`: the load event fires long before
 * react-query has answered, and a page with no rows in it is not a usable list.
 *
 * The marks are taken by the polling predicate itself, at raf resolution, because a
 * `waitForFunction` that returns and is then asked for the time has already lost some.
 */
async function openList(page) {
  await page.goto(`${BASE}/transactions`, { waitUntil: 'commit', timeout: 60_000 });
  await page.waitForFunction(
    () => {
      const n = document.querySelectorAll('tbody tr, ul[aria-label] > li').length;
      // The skeleton, if one is drawn: `ghost-word` is the span `GhostPage` wraps every
      // text node in, so it exists if and only if the reader is looking at one.
      if (document.querySelector('.ghost-word') && window.__ghost === undefined)
        window.__ghost = performance.now();
      if (n > 0 && window.__firstRow === undefined) window.__firstRow = performance.now();
      if (n >= 200 && window.__allRows === undefined) window.__allRows = performance.now();
      return window.__allRows !== undefined;
    },
    null,
    { polling: 'raf', timeout: 120_000 },
  );
  return page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    // The first one is the list's own page 1. Later ones are the reader asking for more,
    // and there are none yet.
    const req = performance
      .getEntriesByType('resource')
      .filter((r) => r.name.includes('/api/transactions'))[0];
    return {
      ghostMs: window.__ghost === undefined ? null : Math.round(window.__ghost),
      firstRowMs: Math.round(window.__firstRow),
      allRowsMs: Math.round(window.__allRows),
      domMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      apiMs: req ? Math.round(req.duration) : null,
      apiStartMs: req ? Math.round(req.startTime) : null,
    };
  });
}

/** Asks for the next page until `rung` of them are in, and says how far it got. */
async function climbTo(page, rung) {
  let pages = 1;
  let lastClickMs = null;
  while (pages < rung) {
    const before = await rowCount(page);
    const button = moreButton(page);
    if ((await button.count()) === 0) break;
    const t0 = Date.now();
    await button.click();
    const grew = await page
      .waitForFunction(
        (n) => document.querySelectorAll('tbody tr, ul[aria-label] > li').length > n,
        before,
        { timeout: 120_000 },
      )
      .then(() => true)
      .catch(() => false);
    if (!grew) break;
    lastClickMs = Date.now() - t0;
    pages++;
  }
  return { pages, lastClickMs };
}

/**
 * Tags every row on screen, then flushes, so a gesture measured afterwards is not charged
 * for this file's own attribute writes. What the tag is for: the answer to a filter is
 * also 200 rows, so a row count cannot say whether the new set has arrived, while a row
 * the old set did not hold can only exist once React has committed the new one.
 */
const tagRows = (page) =>
  page.evaluate(() => {
    const rows = document.querySelectorAll('tbody tr, ul[aria-label] > li');
    for (const r of rows) r.setAttribute('data-bench', '1');
    // Read a geometry to make the browser pay for those writes now rather than inside the
    // measurement below.
    void document.body.offsetHeight;
    return rows.length;
  });

/**
 * How long the list takes to answer a word, from the keystroke that commits it to the
 * frame that shows the first matching row.
 *
 * Enter and not the pause: the box waits `TYPING_PAUSE_MS` (300 ms) after the last
 * keystroke before it asks, and that pause is a decision and not a cost. Add it to every
 * figure here for the reader who types and waits rather than pressing Enter.
 *
 * The value is set through the prototype's own setter, which is how React is made to see a
 * value it did not write; a plain assignment leaves its state holding the old one.
 */
const searchCost = (page, term) =>
  page.evaluate(async (term) => {
    const box = document.querySelector('input[type="search"]');
    if (!box) return { note: 'no search box' };
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(box, term);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    const rows = () => document.querySelectorAll('tbody tr, ul[aria-label] > li');
    const t0 = performance.now();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    // The previous answer stays on screen while this one is fetched, so the signal is the
    // word itself showing up at the top of the list and not the list changing size. Three
    // rows and not one: the unfiltered list's own first row is a Carrefour row once in
    // forty, and that reads as an answer that arrived before the request left.
    const wanted = term.toLowerCase();
    const done = await new Promise((resolve) => {
      const deadline = performance.now() + 30_000;
      const step = () => {
        const top = [...rows()].slice(0, 3);
        if (top.length === 3 && top.every((r) => r.textContent.toLowerCase().includes(wanted)))
          resolve(true);
        else if (performance.now() > deadline) resolve(false);
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    return { ms: Math.round(performance.now() - t0), rows: rows().length, settled: done };
  }, term);

/**
 * How long the list takes to answer a filter, from the click to the frame that shows rows
 * the old set did not hold.
 *
 * The box for the operations nothing files is the one to click: it is one gesture with no
 * dropdown to open, and it replaces about five rows in six, so the new set is unmistakable
 * where a direction would have changed two rows out of 200.
 *
 * Two signals, because neither one covers both ends of the ladder. A rung above 200 rows
 * answers with 200, so the count says it. At 200 rows the count cannot move, and the tag
 * says it instead. And the tag alone is not enough either: the answer to this filter is
 * drawn from rows the reader has already loaded, so above about 1 200 rows every row of
 * the new set is one React keeps and no untagged row is ever created. That is what made a
 * first run sit on this gesture for two minutes and call it unsettled.
 */
const filterCost = (page) =>
  page.evaluate(async () => {
    const box = document.querySelector('input[type="checkbox"]');
    if (!box) return { note: 'no uncategorized box' };
    const rows = () => document.querySelectorAll('tbody tr, ul[aria-label] > li');
    // Scoped exactly as `rows` is: a bare `li:not([data-bench])` matches the navigation and
    // would read as "the new set is here" before the click had done anything at all.
    const fresh = () =>
      document.querySelectorAll(
        'tbody tr:not([data-bench]), ul[aria-label] > li:not([data-bench])',
      );
    const before = rows().length;
    const t0 = performance.now();
    box.click();
    const done = await new Promise((resolve) => {
      const deadline = performance.now() + 30_000;
      const step = () => {
        if (rows().length !== before || fresh().length > 0) resolve(true);
        else if (performance.now() > deadline) resolve(false);
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    return {
      ms: Math.round(performance.now() - t0),
      before,
      rows: rows().length,
      fresh: fresh().length,
      settled: done,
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

/** The scroll ladder: what the page costs once the rows are on screen. */
async function ladderPhase(page, cdp) {
  console.log(
    `# ${BASE} at ${WIDTH}x${HEIGHT}, rungs ${STEPS.join(',')}, ` +
      `${PASSES} passes of ${TICKS} frames each${UNTHROTTLED ? ', frame limiter off' : ''}`,
  );
  console.log(
    'rows\telements\theapMB\tlisteners\tclickMs\t' +
      'cpuMs/frame (med [min-max])\tlayout\trecalc\tscript\tlayouts\tticks/frame',
  );

  let pages = 1;
  let clickMs = null;
  for (const rung of STEPS) {
    const climbed = await climbTo(page, rung - pages + 1);
    pages += climbed.pages - 1;
    clickMs = climbed.lastClickMs ?? clickMs;
    if (pages < rung) {
      console.log(`# out of rows before rung ${rung}: fewer than ${rung * 200} in the database`);
      break;
    }
    const snap = await snapshot(page, cdp);
    // Several passes, and the spread of them: one pass of this bench is not a number.
    const passes = [];
    for (let i = 0; i < PASSES; i++) passes.push(await scrollCost(page, cdp, TICKS));
    if (passes[0].note) {
      console.log(`${snap.rows}\t${passes[0].note}`);
      continue;
    }
    const of = (key) => spread(passes.map((p) => p[key]));
    const cpu = of('cpuMs');
    console.log(
      [
        snap.rows,
        snap.elements,
        snap.heapMB,
        snap.listeners,
        clickMs ?? '-',
        `${cpu.median} [${cpu.min}-${cpu.max}]`,
        of('layoutMs').median,
        of('recalcMs').median,
        of('scriptMs').median,
        of('layouts').median,
        `${of('ticksPerFrame').median} [${of('ticksPerFrame').min}-${of('ticksPerFrame').max}]`,
      ].join('\t'),
    );
  }

  const last = await snapshot(page, cdp);
  console.log(
    `# category pickers: ${last.options} options across ${last.selects} selects ` +
      `(${last.optionsPerSelect} each)`,
  );
  const reRender = await reRenderCost(page);
  console.log(`# whole-list re-render (opening one note): ${JSON.stringify(reRender)}`);
}

/**
 * The wait before the page is a list at all, `PASSES` times over.
 *
 * This one does not walk the ladder: a reload takes the reader back to 200 rows whatever
 * they had asked for, the pagination living in the query and not in the address. So it is a
 * function of the rows in the database, which is why it is measured once per volume.
 *
 * The first pass carries the cold HTTP cache for the bundle and the later ones do not, so
 * every pass is printed rather than only the middle one.
 */
async function loadPhase(page) {
  console.log(`# load of ${BASE}/transactions, ${PASSES} passes, page time (zero = navigation)`);
  console.log('pass\tghostMs\tfirstRowMs\tallRowsMs\tdomMs\tapiMs\tapiStartMs');
  const runs = [];
  for (let i = 0; i < PASSES; i++) {
    const t = await openList(page);
    runs.push(t);
    console.log(
      [i + 1, t.ghostMs ?? 'none', t.firstRowMs, t.allRowsMs, t.domMs, t.apiMs, t.apiStartMs].join(
        '\t',
      ),
    );
  }
  for (const key of ['firstRowMs', 'allRowsMs', 'domMs', 'apiMs']) {
    const s = spread(runs.map((r) => r[key] ?? 0));
    console.log(`# ${key}: median ${s.median} [${s.min}-${s.max}], spread ${s.range}`);
  }
}

/**
 * A search and a filter, at each rung, `REPEATS` climbs each.
 *
 * Both gestures throw the loaded list away: the filters are part of the query key, so the
 * answer is a fresh first page and every row above it is unmounted. That is why each
 * measurement needs its own climb, and why the same word measured again from the 200 rows
 * a filtered list holds is the same request with the teardown taken out.
 */
async function interactPhase(page) {
  console.log(
    `# ${BASE}, search and filter, rungs ${STEPS.join(',')}, ${REPEATS} climbs per rung, ` +
      `words ${TERMS.join('/')}`,
  );
  console.log('rows\tsearchMs (med [min-max])\tfilterMs (med [min-max])\tfromFilteredMs\tfresh');
  for (const rung of STEPS) {
    const search = [];
    const filter = [];
    const again = [];
    let fresh = null;
    let short = false;
    for (let i = 0; i < REPEATS && !short; i++) {
      for (const what of ['search', 'filter']) {
        await openList(page);
        const climbed = await climbTo(page, rung);
        if (climbed.pages < rung) {
          console.log(`# out of rows before rung ${rung}: fewer than ${rung * 200} in the base`);
          short = true;
          break;
        }
        await tagRows(page);
        if (what === 'search') {
          const first = await searchCost(page, TERMS[0]);
          if (first.note || !first.settled) {
            console.log(`# search did not settle at rung ${rung}: ${JSON.stringify(first)}`);
            short = true;
            break;
          }
          search.push(first.ms);
          // Now on 200 filtered rows: the same gesture with nothing to tear down.
          for (const term of TERMS.slice(1)) {
            const next = await searchCost(page, term);
            if (next.settled) again.push(next.ms);
          }
        } else {
          const f = await filterCost(page);
          if (f.note || !f.settled) {
            console.log(`# filter did not settle at rung ${rung}: ${JSON.stringify(f)}`);
            short = true;
            break;
          }
          filter.push(f.ms);
          fresh = f.fresh;
        }
      }
    }
    if (!search.length && !filter.length) continue;
    const show = (xs) =>
      xs.length ? `${spread(xs).median} [${spread(xs).min}-${spread(xs).max}]` : '-';
    console.log([rung * 200, show(search), show(filter), show(again), fresh ?? '-'].join('\t'));
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: [
      '--js-flags=--expose-gc',
      ...(UNTHROTTLED ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []),
    ],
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
    await openList(page);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');

    if (PHASE === 'load') await loadPhase(page);
    else if (PHASE === 'interact') await interactPhase(page);
    else await ladderPhase(page, cdp);

    console.log(`# the page complained: ${complaints.length ? complaints.join(' | ') : 'nothing'}`);
  } finally {
    await browser.close();
  }
}

await main();
