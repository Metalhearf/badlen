/**
 * Touch-target sweep: how big every tappable thing really is, on a device with a finger.
 *
 * The floor is 36px, asked for by the pointer (`pointer-coarse:min-h-9`, held by
 * `apps/web/src/test/touchFloor.test.tsx`). 36 is this project's own choice, settled on
 * 2026-10-19: above the 24px WCAG 2.2 asks at level AA (SC 2.5.8) and below the 44px it
 * asks at AAA (SC 2.5.5), and still clear of the ~34px a 9mm fingertip covers. That test reads the sources: it proves the
 * floor is *spelled* right, and it cannot prove it is *reached*, because jsdom resolves no
 * media query and a class that never applies renders exactly like one that does. So this
 * opens the app on a coarse pointer and measures the boxes.
 *
 * ## Why it emulates a finger, and why it says so out loud
 *
 * `hasTouch: true` is what makes `(pointer: coarse)` match in Chromium; without it every
 * `pointer-coarse:` utility in the app is dead and the sweep would measure the mouse-sized
 * controls, report forty findings, and be wrong about all of them. The reverse mistake is
 * worse: a sweep that quietly lost the touch flag would report a clean app. So the first
 * thing it does on the first page is ask the browser whether the media query matches, and
 * it refuses to measure anything if it does not.
 *
 * ## What a target's size is
 *
 * Not the element's box: the region a finger can land on and hit it. Three things make
 * those differ, and all three are in this app:
 *
 *  - **A pseudo-element or an overlay child** that stretches past the box (`::after` with
 *    `position:absolute; inset:-8px` is the usual trick). The box is small, the target is
 *    not.
 *  - **A `<label>`**, which activates its control from anywhere on itself. The control can
 *    be a 1px `sr-only` input and the target is the whole label.
 *  - **Something on top of it**, which takes the tap instead.
 *
 * So the size is measured by hit-testing: from the centre outward, as far as
 * `elementFromPoint` still answers with the element (or a descendant of it, or a label
 * bound to it). An element whose own centre answers with something else is occluded, and
 * that is reported as its own fact rather than folded into a size.
 *
 * Hit-testing only works inside the viewport, so the page is walked down in screenfuls and
 * each element is measured on the first screenful that holds it whole with the floor's worth
 * of room on every side of the box: outside the viewport `elementFromPoint` answers null,
 * which the probe cannot tell apart from "something else is there", so a 14px mark measured
 * two pixels below the top of the screen reads 45 x 36 where the same mark reads 46
 * everywhere else. Whatever no screenful caught that way is then centred with
 * `scrollIntoView` and probed there, one target at a time, which is the most room the
 * document can give it. What even that cannot bring into view whole (a row inside a
 * horizontal scroller, mostly) is measured on its box alone and counted separately: its size
 * is a floor on the truth, never an overstatement.
 *
 * ## What is not a finding
 *
 *  - **An inactive control.** `disabled` and `aria-disabled` accept no pointer action.
 *  - **`pointer-events: none`.** Same, by CSS.
 *  - **An inline target.** WCAG 2.5.5 and 2.5.8 both exempt a target inside a sentence:
 *    a link in a paragraph is as tall as its line and making it 36px would push the words
 *    apart. Detected as an inline-displayed element sharing its block with other text.
 *  - **A target with no visible box**, which no pointer can reach anyway.
 *
 * The undersized ones that remain are reported with the distance to their nearest
 * neighbour, because a small control alone in a corner and a small control in a row of
 * five are not the same risk, and WCAG 2.5.8 makes exactly that distinction.
 *
 * ## What a click opens: `OVERLAYS=1`
 *
 * Everything above measures a page nobody has touched, so a dialog that is not open draws
 * nothing, has a box of nothing, and is counted as an element drawn nowhere. Its buttons
 * are in no line of the report. With `OVERLAYS=1` the run presses the controls of each
 * route instead and measures what appears: the close cross of a dialog, the entries of a
 * dropdown and the switches of a drawer are exactly the shape of control that is drawn at
 * icon size. The pressing is `tools/lib/badlen-overlays.mjs`, shared with `dialogs.mjs`,
 * `contrast.mjs`, `a11y.mjs` and `keyboard.mjs` so every sweep that opens something opens
 * the same panels the same way.
 *
 * Inside an overlay the measure is bounded to the panel, so the two hundred rows of
 * `/operations` are not measured a second time under the name of the dialog in front of
 * them, and an overlay whose signature was already measured on this screen is opened and
 * skipped. The hit test stays a question asked of the whole document: what takes a tap at
 * a point is whatever is painted there, panel or not.
 *
 * The page is not walked down in screenfuls in that mode, because a panel is not the page:
 * a fixed dialog does not move when the document scrolls, and a dialog that locks the
 * body's scroll answers no scroll at all, which leaves most of a panel's targets
 * unprobed. Each target is centred with `scrollIntoView` instead, which scrolls whatever
 * really scrolls around it: the panel's own `overflow-y-auto`, or the document when the
 * panel rides with it. What neither can bring into view is measured on its box alone,
 * like everything else unprobed.
 *
 * This is NOT part of `pnpm test`. It needs a live instance and a browser. See
 * tools/README.md.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  discoverRoutes,
  openRoute,
  routesFromEnv,
  SessionLost,
  signInOnce,
  STATIC_ROUTES,
  waitForContent,
  waitForStillness,
} from './lib/badlen-page.mjs';
import { eachOverlay, openRouteForOverlays } from './lib/badlen-overlays.mjs';
import { measureTargets } from './lib/touch-measure.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The instance to measure. Always an address given from outside; never one in here. */
const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
/** Where the JSON report lands, when one is asked for. */
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'touch-out');
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
/** How long a route gets to show real content before it is filed as unmeasured. */
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
/** Set ROUTES to measure a subset; it also turns link discovery off. */
const ROUTES_OVERRIDE = routesFromEnv(process.env.ROUTES);
/** The floor, in CSS pixels. 36 is the project's choice; see the header. */
const FLOOR = Number(process.env.FLOOR ?? 36);
/** Press the controls of each route and measure what they open, instead of the page. */
const OVERLAYS = process.env.OVERLAYS === '1';
/** At most how long an overlay is given to appear, or to close. A ceiling, never a wait. */
const OPEN_WAIT = Number(process.env.OPEN_WAIT ?? 350);
/** Controls pressed per route, at most. Eighty covers every page of this app. */
const MAX_CANDIDATES = Number(process.env.MAX_CANDIDATES ?? 80);
/** A control that has never opened anything is pressed on this many routes, then dropped. */
const TRIES_PER_SIGNATURE = Number(process.env.TRIES_PER_SIGNATURE ?? 2);
/**
 * The screens, all of them held by a finger.
 *
 * A phone and a tablet, because this app switches layout at `md` (768px) and several of
 * its coarse-pointer rules are written `max-lg:pointer-coarse:`: the two sides of that
 * line are different markup and the phone alone would leave half of it unmeasured.
 */
const VIEWPORTS = (process.env.VIEWPORTS ?? '390x844,820x1180').split(',').map((spec) => {
  const [w, h] = spec.split('x').map(Number);
  return { width: w, height: h, label: spec };
});

/* -------------------------------------------------------------- the measure, */

async function measureRoute(page, route) {
  await openRoute(page, BASE, route, {
    refusing: 'measuring the login form under every route name',
  });
  const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
  if (!ready) return { route, unmeasured: why };
  await page.waitForLoadState('networkidle').catch(() => {});
  await waitForStillness(page);
  const measurement = await page.evaluate(measureTargets, [FLOOR, false]);
  return { route, ...measurement };
}

/* ------------------------------------------- the measure, inside what opens, */

/**
 * Presses the controls of one route and measures the targets of what appears.
 *
 * `tried` and `seen` are carried across the routes of one screen: a control that has opened
 * nothing on two routes is dropped, and a panel already measured on this screen is opened,
 * counted as a repeat and closed. They are not carried across the two screens, because the
 * phone and the tablet are different markup and a panel measured on one says nothing about
 * the other, which is the whole reason this sweep walks two.
 */
async function measureRouteOverlays(page, route, tried, seen) {
  const small = [];
  const covered = [];
  const declared = [];
  const found = [];
  const exempt = { inactive: 0, noPointer: 0, invisible: 0, inline: 0 };
  let targets = 0;
  let unprobed = 0;
  const tally = { clicks: 0, repeats: 0, unmeasured: null };

  const walk = eachOverlay(page, route, {
    open: () =>
      openRouteForOverlays(page, BASE, route, {
        timeout: CONTENT_TIMEOUT,
        limit: MAX_CANDIDATES,
      }),
    tried,
    seen,
    tally,
    tries: TRIES_PER_SIGNATURE,
    limit: MAX_CANDIDATES,
    openWait: OPEN_WAIT,
    settleTimeout: CONTENT_TIMEOUT,
  });
  for await (const { overlay, candidate } of walk) {
    const inside = await page.evaluate(measureTargets, [FLOOR, true]);
    const where = overlay.name || overlay.signature;
    targets += inside.targets;
    unprobed += inside.unprobed;
    for (const [k, v] of Object.entries(inside.exempt)) exempt[k] += v;
    for (const x of inside.small) small.push({ ...x, overlay: where });
    for (const x of inside.covered) covered.push({ ...x, overlay: where });
    for (const x of inside.declared) declared.push({ ...x, overlay: where });
    found.push({
      signature: overlay.signature,
      name: overlay.name,
      role: overlay.role,
      targets: inside.targets,
      small: inside.small.length,
      trigger: candidate.words,
    });
  }
  if (tally.unmeasured) return { route, unmeasured: tally.unmeasured };

  return {
    route,
    targets,
    unprobed,
    exempt,
    small,
    covered,
    declared,
    overlays: found,
    clicks: tally.clicks,
    repeats: tally.repeats,
  };
}

/* ------------------------------------------------------------------ run it, */

const writing = await mkdir(OUT_DIR, { recursive: true }).then(
  () => true,
  (e) => {
    console.log(`No JSON report: ${OUT_DIR} is not writable (${e.code}). Set OUT_DIR.`);
    return false;
  },
);

const browser = await chromium.launch({ executablePath: CHROMIUM_PATH });
const results = [];
let stopped = null;

try {
  const session = await signInOnce(browser, BASE);
  let routes = ROUTES_OVERRIDE;

  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      storageState: session,
      viewport: { width: viewport.width, height: viewport.height },
      // The whole point of this sweep. Without it every `pointer-coarse:` utility in the
      // app is inert and the measurement is of another product.
      hasTouch: true,
      locale: 'fr-FR',
    });
    const page = await context.newPage();

    if (!routes) {
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      const discovered = await discoverRoutes(page, BASE, { timeout: CONTENT_TIMEOUT }).catch(
        () => [],
      );
      routes = [...STATIC_ROUTES, ...discovered];
      console.log(`${discovered.length} address(es) discovered in the wealth section:`);
      for (const r of discovered) console.log(`  /${r}`);
      if (!discovered.length) {
        console.log('  NONE: no category, no tab and no account is in this run.');
      }
      console.log(`${routes.length} route(s)\n`);
    }

    // Asked of the browser, not assumed of the option: a sweep that lost the finger
    // measures mouse-sized controls and calls them defects, or measures a product whose
    // floor never turned on and calls it clean. Both are silent.
    const pointer = await page.evaluate(() => ({
      coarse: matchMedia('(pointer: coarse)').matches,
      hover: matchMedia('(hover: hover)').matches,
    }));
    if (!pointer.coarse) {
      throw new SessionLost(
        `(pointer: coarse) does not match at ${viewport.label}: every pointer-coarse: rule ` +
          `in the app is inert and nothing measured here would be about a finger. ` +
          `Refusing to measure.`,
      );
    }
    console.log(
      `=== ${viewport.label}, (pointer: coarse) matches, (hover: hover) ` +
        `${pointer.hover ? 'matches' : 'does not match'}\n`,
    );

    /** Signature -> how many routes have pressed it, for the overlay walk on this screen. */
    const tried = new Map();
    /** Overlay signatures already measured on this screen: the same panel is the same panel. */
    const seen = new Set();

    for (const [index, route] of routes.entries()) {
      const label = route || 'dashboard';
      process.stdout.write(`[${viewport.label} ${index + 1}/${routes.length}] /${label} `);
      const result = OVERLAYS
        ? await measureRouteOverlays(page, route, tried, seen)
        : await measureRoute(page, route);
      results.push({ ...result, viewport: viewport.label });
      if (result.unmeasured) console.log(`: NOT MEASURED, ${result.unmeasured}`);
      else {
        console.log(
          `: ${OVERLAYS ? `${result.clicks} control(s) pressed, ${result.overlays.length} overlay(s) measured${result.repeats ? `, ${result.repeats} already measured elsewhere` : ''}, ` : ''}` +
            `${result.targets} target(s), ${result.small.length} under ${FLOOR}px ` +
            `(${result.unprobed} measured on their box alone)`,
        );
      }
    }
    await context.close();
  }
} catch (e) {
  stopped = e;
} finally {
  await browser.close();
}

/* ------------------------------------------------------------- the report, */

console.log('\n' + '='.repeat(78));
console.log(`TOUCH-TARGET SWEEP of ${BASE}, floor ${FLOOR}px, on a coarse pointer`);
console.log('='.repeat(78));

// Said here and not only at the end, because a partial report reads exactly like a
// complete one: the routes the run never reached leave no line anywhere below.
if (stopped) {
  console.log(
    `\nINCOMPLETE. The run stopped after ${results.length} reading(s): ${stopped.message}\n` +
      `Everything below is what it had measured by then, and says nothing about the rest.`,
  );
}

const unmeasured = results.filter((r) => r.unmeasured);
if (unmeasured.length) {
  console.log('\nPAGES NEVER MEASURED, and their silence below means nothing\n');
  for (const r of unmeasured) {
    console.log(`  [${r.viewport}] /${r.route || 'dashboard'}: ${r.unmeasured}`);
  }
}

/** One control too small on nine routes is one defect, not nine. */
function group(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, { ...row, n: 0, routes: new Set(), viewports: new Set() });
    const g = groups.get(id);
    g.n += 1;
    g.routes.add(row.route);
    g.viewports.add(row.viewport);
    g.width = Math.min(g.width, row.width);
    g.height = Math.min(g.height, row.height);
    if (row.nearest !== null) g.nearest = Math.min(g.nearest ?? Infinity, row.nearest);
  }
  return [...groups.values()].sort((a, b) => b.n - a.n);
}

/**
 * Which panel a row was measured in, when it was measured in one.
 *
 * Part of the grouping key and not only of the line: the same close cross drawn in two
 * dialogs is two components to fix, and a signature alone would collapse them into one
 * finding naming whichever panel came first.
 */
const panel = (g) => (g.overlay ? ` inside « ${g.overlay} »` : '');

const measured = results.filter((r) => !r.unmeasured);
const small = group(
  measured.flatMap((r) =>
    r.small.map((x) => ({ ...x, route: r.route || 'dashboard', viewport: r.viewport })),
  ),
  (x) => `${x.signature}|${x.overlay ?? ''}`,
);

console.log(
  `\nTARGETS UNDER ${FLOOR}px: ${small.length} component(s), ` +
    `${small.reduce((n, g) => n + g.n, 0)} target(s)\n`,
);
for (const g of small) {
  console.log(
    `  ${g.signature}${panel(g)} — ${g.width} x ${g.height} px (measured on ${g.how}), ` +
      `${g.n} target(s), nearest neighbour ${g.nearest ?? '?'}px`,
  );
  console.log(
    `      ${g.routes.size} route(s) at ${[...g.viewports].join(' and ')}: ` +
      `${[...g.routes].slice(0, 5).join(', ')}${g.routes.size > 5 ? ', …' : ''}`,
  );
  console.log(`      « ${g.sample} »`);
}
if (!small.length) console.log(`  every target measured is at least ${FLOOR}px in both axes.`);

// A target of the right size that something else takes the tap for is as unusable as one
// too small, and no size measurement says so: this is the other half of "everything that
// can be clicked can be reached".
const covered = group(
  measured.flatMap((r) =>
    (r.covered ?? []).map((x) => ({ ...x, route: r.route || 'dashboard', viewport: r.viewport })),
  ),
  (x) => `${x.signature}|${x.by}|${x.overlay ?? ''}`,
);
console.log(
  `\nTARGETS SOMETHING ELSE TAKES THE TAP FOR: ${covered.length} component(s), ` +
    `${covered.reduce((n, g) => n + g.n, 0)} target(s)\n`,
);
for (const g of covered) {
  console.log(
    `  ${g.signature}${panel(g)} — its own centre answers with ${g.by}, ${g.n} target(s)`,
  );
  if (g.bySample) console.log(`      what answers: « ${g.bySample} »`);
  console.log(
    `      ${g.routes.size} route(s) at ${[...g.viewports].join(' and ')}: ` +
      `${[...g.routes].slice(0, 5).join(', ')}${g.routes.size > 5 ? ', …' : ''}`,
  );
  console.log(`      « ${g.sample} »`);
}
if (!covered.length) console.log('  every target on screen answers for its own centre.');

// Printed in full, every run: an exemption the app claims for itself is a claim to be read
// and argued with, never a line the report is allowed to swallow.
const declared = group(
  measured.flatMap((r) =>
    (r.declared ?? []).map((x) => ({ ...x, route: r.route || 'dashboard', viewport: r.viewport })),
  ),
  (x) => `${x.signature}|${x.why}|${x.overlay ?? ''}`,
);
console.log(
  `\nEXEMPTIONS THE MARKUP CLAIMS (data-touch-exempt): ${declared.length} claim(s), ` +
    `${declared.reduce((n, g) => n + g.n, 0)} target(s) left unmeasured\n`,
);
for (const g of declared) {
  console.log(`  ${g.signature}${panel(g)} — « ${g.why} », ${g.n} target(s)`);
  console.log(
    `      ${g.routes.size} route(s) at ${[...g.viewports].join(' and ')}: ` +
      `${[...g.routes].slice(0, 5).join(', ')}${g.routes.size > 5 ? ', …' : ''}`,
  );
}
if (!declared.length) console.log('  the app claims none.');

// Printed whatever it found, and this is the point of it: a panel with nothing to report
// and a panel nobody opened leave the same blank above, and only this list tells them
// apart.
if (OVERLAYS) {
  const opened = measured.flatMap((r) =>
    (r.overlays ?? []).map((o) => ({ ...o, route: r.route || 'dashboard', viewport: r.viewport })),
  );
  console.log(`\nWHAT WAS OPENED: ${opened.length} panel(s) measured\n`);
  for (const o of opened) {
    console.log(
      `  « ${o.name || o.signature} » (${o.role ?? 'no role'}) on ${o.route} at ` +
        `${o.viewport}, from "${o.trigger}"`,
    );
    console.log(`      ${o.targets} target(s), ${o.small} under ${FLOOR}px`);
  }
  if (!opened.length)
    console.log('  nothing opened: every section above is empty for that reason.');
}

const sum = (key) => measured.reduce((n, r) => n + (r[key] ?? 0), 0);
const sum2 = (key) => measured.reduce((n, r) => n + (r[key]?.length ?? 0), 0);
const exempt = measured.reduce(
  (acc, r) => {
    for (const [k, v] of Object.entries(r.exempt ?? {})) acc[k] = (acc[k] ?? 0) + v;
    return acc;
  },
  { inactive: 0, noPointer: 0, invisible: 0, inline: 0 },
);
console.log(
  `\n${measured.length} reading(s) over ${new Set(measured.map((r) => r.route)).size} route(s) ` +
    `and ${VIEWPORTS.length} screen(s), ${sum('targets')} target(s) measured ` +
    `(${sum('unprobed')} of them on their box alone, never having come into view whole: ` +
    `their size is a floor on the truth). Left out: ${exempt.inactive} inactive, ` +
    `${exempt.noPointer} with pointer-events:none, ${exempt.invisible} drawn nowhere, ` +
    `${exempt.inline} inline in a sentence.` +
    (OVERLAYS
      ? ` Measured inside ${sum2('overlays')} panel(s) opened by ${sum('clicks')} press(es); ` +
        `the pages themselves are measured by the same run without OVERLAYS=1.`
      : ` A menu that is closed and a dialog that is not open draw nothing, so they are in ` +
        `no line above.`),
);

if (writing) {
  const file = join(OUT_DIR, OVERLAYS ? 'touch-overlays.json' : 'touch.json');
  await writeFile(
    file,
    JSON.stringify({ base: BASE, floor: FLOOR, overlays: OVERLAYS, results }, null, 2),
  );
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
