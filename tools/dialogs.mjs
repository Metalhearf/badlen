/**
 * Overlay sweep: what the keyboard can do once a dialog, a drawer or a menu is open.
 *
 * The other sweeps measure a page at rest, and what a page at rest cannot show is named
 * in `keyboard.mjs`'s own header: "a dialog that is not open and a menu that is closed,
 * and therefore the two questions those ask: whether focus is held inside them while they
 * are open, and whether it is handed back to the trigger when they close". This file is
 * that walk. It presses a control, waits to see whether something opened on top of the
 * page, and then asks four questions of what it finds, all four of them facts:
 *
 *  - **Does focus go in?** A modal dialog that opens while focus stays on the page behind
 *    it means the next `Tab` lands behind the overlay (WCAG 2.4.3, and the ARIA authoring
 *    practices for `aria-modal`).
 *  - **Does focus stay in?** `aria-modal="true"` tells a screen reader that the rest of
 *    the document is not there. If `Tab` reaches it anyway, the two halves of the same
 *    page disagree, and a keyboard visitor is typing into a form they cannot see (2.4.3,
 *    2.4.11).
 *  - **Is there a way out with a key?** An overlay whose only close is a mouse click on a
 *    backdrop is a keyboard trap (2.1.2).
 *  - **Does focus come back?** Closing an overlay destroys the element focus was on. If
 *    nothing catches it, focus falls to `<body>` and the next `Tab` restarts at the top of
 *    the document, three hundred stops from the row the visitor was on (2.4.3).
 *  - **Can a mouse reach everything in it?** The four above are a keyboard visitor's, and
 *    an overlay can pass all four while a mouse cannot finish the form: a panel taller
 *    than the window with nothing to scroll has its last controls outside the window and
 *    no gesture that brings them in (2.1.1 is about the keyboard, this one is the plain
 *    fact that a button nobody can click is a button that is not there). Asked twice, at
 *    the run's own window and at `REACH_HEIGHT`, because a tall panel fits a tall window
 *    and the sweep's 900px default is taller than most laptops ever are.
 *
 * ## Why the openers are discovered and not written down
 *
 * A list of "click this on that page" would be a second inventory to keep, and a list that
 * goes quietly wrong leaves pages in no sweep at all while every report reads exactly as
 * clean as a complete one. So nothing is written down here. On each route every
 * enabled control that is not a link is pressed, one at a time, and whatever appears on
 * top of the page is measured. A control that opens nothing costs one click and the page
 * is reloaded only when something opened or when the click navigated.
 *
 * Links are left alone because a link is a page and not an overlay, and the signing-out
 * control is left alone because every route after it would be the login form measured
 * under another name.
 *
 * ## What counts as an overlay
 *
 * An element that was not in the document before the click and that either says what it is
 * (`role="dialog"`, `alertdialog`, `menu`, `listbox`, or `aria-modal="true"`) or behaves
 * like one without saying it: positioned, covering a quarter of the viewport or more, and
 * holding something focusable. The second half exists so that an overlay with no role is a
 * finding rather than a silence, and the report says which of the two found it.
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
  routesFromEnv,
  signInOnce,
  STATIC_ROUTES,
} from './lib/badlen-page.mjs';
import {
  closedOverlay,
  openedOverlay,
  openRouteForOverlays,
  prepareRoute,
} from './lib/badlen-overlays.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'dialogs-out');
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
const ROUTES_OVERRIDE = routesFromEnv(process.env.ROUTES);
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/** At most how long an overlay is given to appear, or to close. A ceiling, never a wait. */
const OPEN_WAIT = Number(process.env.OPEN_WAIT ?? 350);
/** `Tab` presses inside one overlay before the walk is called a lap. */
const MAX_TABS = Number(process.env.MAX_TABS ?? 40);
/**
 * The short window every open overlay is also measured in.
 *
 * 660, which is about what a 1366x768 laptop leaves once the browser's own chrome is off
 * it, and the width of the band where the entry dialog's Save button was unreachable. A
 * run at `HEIGHT` alone answers for the window it ran in and for no other, which is how a
 * dialog nobody could finish passed this sweep four times. Only the height changes: this
 * app's layout branches on width, and a sweep that narrowed the window would be measuring
 * a different set of components under the same names.
 */
const REACH_HEIGHT = Number(process.env.REACH_HEIGHT ?? 660);
/** Controls pressed on one route, at most. A route that hits it is printed as truncated. */
const MAX_CANDIDATES = Number(process.env.MAX_CANDIDATES ?? 80);
/**
 * How many routes may press the same control before it is left alone.
 *
 * The header and the sidebar are on all 54 routes, so without this the sweep presses the
 * same theme switch fifty-four times. Two and not one: the same shape on two pages can
 * open two different things, and the second try is what makes the answer about the
 * control rather than about the page.
 */
const TRIES_PER_SIGNATURE = Number(process.env.TRIES_PER_SIGNATURE ?? 2);

/* -------------------------------------------------------------- the measure, */

/**
 * The four questions, asked of one open overlay.
 *
 * In this order because each one leaves the page where the next one has to start: the walk
 * begins wherever opening left focus, and the close has to happen with focus inside.
 */
/**
 * The fifth question, asked before the other four touch anything.
 *
 * Before, because the keyboard walk starts wherever opening left the focus and ends with
 * the overlay closed, and there would be nothing left to measure after it.
 *
 * Twice, because reach is a fact about a panel AND a window: the same dialog is fine at
 * 900 and unusable at 660. The short pass shrinks the height alone and puts it back; an
 * overlay that did not survive the resize is reported as not asked rather than as clean.
 */
async function measureReach(page, overlay) {
  const here = await page.evaluate(() => window.__dlg.reach());
  if (HEIGHT <= REACH_HEIGHT) return { here, short: here, resized: false };

  await page.setViewportSize({ width: WIDTH, height: REACH_HEIGHT });
  // A resize re-runs the layout and, on this app, the width-driven branches of it. Given
  // a moment rather than raced, since what is being measured is where boxes landed.
  await page.waitForTimeout(150);
  const short = await page.evaluate(() => window.__dlg.reach()).catch(() => null);
  await page.setViewportSize({ width: WIDTH, height: HEIGHT });
  await page.waitForTimeout(150);
  return { here, short, resized: true, overlay: overlay.signature };
}

async function measureOverlay(page, overlay) {
  const reach = await measureReach(page, overlay);
  const walk = [];
  let leaked = null;
  let closedByTab = false;
  for (let i = 0; i < MAX_TABS; i += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => window.__dlg.focusNow());
    if (at.closed) {
      closedByTab = true;
      break;
    }
    walk.push(at.where);
    if (at.where !== 'inside' && !leaked) leaked = { after: i + 1, ...at };
    // A lap of an overlay that holds focus: as many stops as it has focusable children,
    // all of them inside, is as much as this needs to know.
    if (walk.length > overlay.focusables + 2 && !leaked) break;
  }

  // Escape first, because it is the one the authoring practices name and the one a visitor
  // tries. A menu that closed under the walk itself is closed by design, not by a key.
  let state = { closed: closedByTab, focus: null, signature: null };
  // Null and not false when the walk closed it first: a key that was never pressed did
  // not fail, and a report saying "Escape does nothing" about it would be inventing.
  let escapeCloses = closedByTab ? null : false;
  let closedBy = closedByTab ? 'the walk itself (it closes when focus leaves)' : null;
  if (!closedByTab) {
    await page.keyboard.press('Escape');
    state = await closedOverlay(page, OPEN_WAIT);
    escapeCloses = state.closed;
    if (escapeCloses) closedBy = 'Escape';
    else {
      // Focus put inside on purpose, so that "is it handed back" is asked of every
      // overlay the same way, including the ones that never took focus themselves.
      const closer = await page.evaluate(() => window.__dlg.focusCloser());
      if (closer) {
        await page.keyboard.press('Enter');
        state = await closedOverlay(page, OPEN_WAIT);
        if (state.closed) closedBy = 'the control inside it that says it closes it';
      }
    }
  }
  if (closedByTab) state = await page.evaluate(() => window.__dlg.afterClose());

  return {
    ...overlay,
    reach,
    tabs: walk.length,
    inside: walk.filter((w) => w === 'inside').length,
    leaked,
    closedByTab,
    escapeCloses,
    closedBy,
    focusAfterClose: closedBy ? state.focus : null,
    focusAfterCloseAt: closedBy ? state.signature : null,
  };
}

async function measureRoute(page, route, tried) {
  let opened = await openRouteForOverlays(page, BASE, route, {
    timeout: CONTENT_TIMEOUT,
    limit: MAX_CANDIDATES,
  });
  if (!opened.ready) return { route, unmeasured: opened.why };

  const found = [];
  const skipped = [];
  const vanished = [];
  let clicks = 0;
  const candidates = opened.candidates;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const history = tried.get(candidate.signature) ?? { tries: 0, opened: 0 };
    if (history.opened === 0 && history.tries >= TRIES_PER_SIGNATURE) {
      skipped.push(candidate.signature);
      continue;
    }

    const before = page.url();
    const click = await page.evaluate((s) => window.__dlg.press(s), candidate.signature);
    // The control was there when the route was prepared and is not there now: something
    // an earlier click did took it away. Counted rather than skipped in silence, because
    // a route where half the controls vanish is a route half measured.
    if (click.gone) {
      vanished.push(candidate.signature);
      continue;
    }
    clicks += 1;
    history.tries += 1;
    tried.set(candidate.signature, history);

    const overlay = await openedOverlay(page, OPEN_WAIT, CONTENT_TIMEOUT);
    if (!overlay) {
      // Nothing on top. If the click navigated, the page the next candidate's mark was
      // written on is gone, so the route is started again.
      if (page.url() !== before) {
        opened = await openRouteForOverlays(page, BASE, route, {
          timeout: CONTENT_TIMEOUT,
          limit: MAX_CANDIDATES,
        });
        if (!opened.ready) return { route, unmeasured: opened.why, found, clicks };
      } else {
        await page.evaluate(() => window.__dlg.restoreIfToggled());
      }
      continue;
    }

    history.opened += 1;
    tried.set(candidate.signature, history);
    const measured = await measureOverlay(page, overlay);
    found.push({ ...measured, trigger: candidate.signature, triggerWords: candidate.words });

    // The next candidate has to be pressed on a page in a known state. An overlay that
    // refused to close is still on top of everything, so that route starts again; one that
    // closed leaves the page as it was, and only the marks need writing again, since a
    // React re-render can have replaced the nodes they were on. The difference is eleven
    // reloads of a two-hundred-row page on /operations alone.
    if (measured.closedBy) {
      opened = await prepareRoute(page, MAX_CANDIDATES).then((prepared) => ({
        ready: true,
        ...prepared,
      }));
    } else {
      opened = await openRouteForOverlays(page, BASE, route, {
        timeout: CONTENT_TIMEOUT,
        limit: MAX_CANDIDATES,
      });
      if (!opened.ready) return { route, unmeasured: opened.why, found, clicks };
    }
  }

  await page.evaluate(() => window.__dlg.clean()).catch(() => {});
  return {
    route,
    found,
    clicks,
    candidates: candidates.length,
    truncated: opened.truncated,
    skipped,
    vanished,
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
/** Signature -> how many routes have pressed it, and how often it opened something. */
const tried = new Map();
let stopped = null;

try {
  const session = await signInOnce(browser, BASE);
  const context = await browser.newContext({
    storageState: session,
    viewport: { width: WIDTH, height: HEIGHT },
    locale: 'fr-FR',
  });
  const page = await context.newPage();
  // A control that opens the operating system's file picker would hang the sweep on the
  // first import button. Answering with no file is what pressing Cancel there does.
  page.on('filechooser', (chooser) => chooser.setFiles([]).catch(() => {}));

  let routes = ROUTES_OVERRIDE;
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

  for (const [index, route] of routes.entries()) {
    const label = route || 'dashboard';
    process.stdout.write(`[${index + 1}/${routes.length}] /${label} `);
    const result = await measureRoute(page, route, tried);
    results.push(result);
    if (result.unmeasured) console.log(`: NOT MEASURED, ${result.unmeasured}`);
    else {
      const bad = (result.found ?? []).filter(
        (o) =>
          o.focusOnOpen !== 'inside' ||
          o.leaked ||
          !o.closedBy ||
          (!o.closedByTab && o.focusAfterClose === 'body'),
      ).length;
      const stranded = (result.found ?? []).filter(
        (o) => o.reach?.short?.unreachable.length || o.reach?.here?.unreachable.length,
      ).length;
      console.log(
        `: ${result.clicks} control(s) pressed, ${result.found.length} overlay(s), ` +
          `${bad} with a keyboard defect` +
          `${stranded ? `, ${stranded} with a control out of reach` : ''}` +
          `${result.skipped?.length ? `, ${result.skipped.length} left alone` : ''}` +
          `${result.vanished?.length ? `, ${result.vanished.length} vanished` : ''}` +
          `${result.truncated ? `, TRUNCATED at ${MAX_CANDIDATES}` : ''}`,
      );
    }
  }
  await context.close();
} catch (e) {
  stopped = e;
} finally {
  await browser.close();
}

/* ------------------------------------------------------------- the report, */

console.log('\n' + '='.repeat(78));
console.log(`OVERLAY SWEEP of ${BASE} at ${WIDTH}x${HEIGHT}: dialogs, drawers and menus`);
console.log('='.repeat(78));

if (stopped) {
  console.log(
    `\nINCOMPLETE. The run stopped after ${results.length} route(s): ${stopped.message}\n` +
      `Everything below is what it had opened by then, and says nothing about the rest.`,
  );
}

const unmeasured = results.filter((r) => r.unmeasured);
if (unmeasured.length) {
  console.log('\nPAGES NEVER OPENED, and their silence below means nothing\n');
  for (const r of unmeasured) console.log(`  /${r.route || 'dashboard'}: ${r.unmeasured}`);
}

const measured = results.filter((r) => !r.unmeasured);
const truncated = measured.filter((r) => r.truncated);
if (truncated.length) {
  console.log(`\nROUTES WHOSE CONTROLS WERE NOT ALL PRESSED, at ${MAX_CANDIDATES} per route\n`);
  for (const r of truncated) console.log(`  /${r.route || 'dashboard'}`);
}

const overlays = measured.flatMap((r) =>
  (r.found ?? []).map((o) => ({ ...o, route: r.route || 'dashboard' })),
);

/** One dialog reached from nine rows on three pages is one component, not twenty-seven. */
function group(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, { ...row, n: 0, routes: new Set(), triggers: new Set() });
    const g = groups.get(id);
    g.n += 1;
    g.routes.add(row.route);
    g.triggers.add(row.triggerWords || row.trigger);
  }
  return [...groups.values()].sort((a, b) => b.n - a.n);
}
const where = (g) =>
  `      ${g.routes.size} route(s): ${[...g.routes].slice(0, 5).join(', ')}${g.routes.size > 5 ? ', …' : ''}` +
  `\n      opened by: ${[...g.triggers].slice(0, 3).join(' / ')}`;
const title = (o) => `${o.name || '(unnamed)'} — ${o.signature.split('|')[0]}`;

const notEntered = group(
  overlays.filter((o) => o.focusOnOpen !== 'inside'),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS THAT OPEN WITHOUT TAKING FOCUS: ${notEntered.length} component(s), ` +
    `${notEntered.reduce((n, g) => n + g.n, 0)} opening(s)\n`,
);
for (const g of notEntered) {
  console.log(`  ${title(g)} — focus stays on the ${g.focusOnOpen}, ${g.n} opening(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!notEntered.length) console.log('  every overlay opened moved focus inside itself.');

const leaking = group(
  overlays.filter((o) => o.leaked),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS THE KEYBOARD WALKS OUT OF: ${leaking.length} component(s), ` +
    `${leaking.reduce((n, g) => n + g.n, 0)} opening(s)\n`,
);
for (const g of leaking) {
  console.log(
    `  ${title(g)}${g.modal ? ', aria-modal="true"' : ''} — Tab number ${g.leaked.after} ` +
      `lands on ${g.leaked.signature}, outside it, ${g.n} opening(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.leaked.sample ?? g.sample} »`);
}
if (!leaking.length) console.log('  every overlay opened held the keyboard inside itself.');

const trapped = group(
  overlays.filter((o) => !o.closedBy),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS WITH NO WAY OUT BUT THE MOUSE: ${trapped.length} component(s), ` +
    `${trapped.reduce((n, g) => n + g.n, 0)} opening(s)\n`,
);
for (const g of trapped) {
  console.log(
    `  ${title(g)} — Escape leaves it open and no control inside it closed it, ${g.n} opening(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!trapped.length) console.log('  every overlay opened closed with a key.');

// Wider than the list above, which only holds overlays no key at all closes: an Escape
// that stopped working is a regression even where a Cancel button still answers Enter.
const escapeDead = group(
  overlays.filter((o) => o.escapeCloses === false),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS ESCAPE DOES NOT CLOSE: ${escapeDead.length} component(s), ` +
    `${escapeDead.reduce((n, g) => n + g.n, 0)} opening(s)\n`,
);
for (const g of escapeDead) {
  console.log(
    `  ${title(g)} — Escape leaves it open, ${g.closedBy ? `closed by ${g.closedBy}` : 'and nothing else closed it'}, ${g.n} opening(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!escapeDead.length) console.log('  every overlay opened closed on Escape.');

// A walk that tabbed its way out of an overlay is not an overlay that dropped anything:
// focus went where `Tab` sent it, and on the last stop of a document that is `<body>`,
// which is the browser cycling out of the page. Only a close by a key, with focus inside,
// asks the question this section reports. The "1 an" list of /reglages/apparence, whose
// trigger is the thirty-fifth and last stop of that page, is what taught this one.
const dropped = group(
  overlays.filter((o) => o.closedBy && !o.closedByTab && o.focusAfterClose === 'body'),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS THAT DROP FOCUS WHEN THEY CLOSE: ${dropped.length} component(s), ` +
    `${dropped.reduce((n, g) => n + g.n, 0)} opening(s)\n`,
);
for (const g of dropped) {
  console.log(
    `  ${title(g)} — closed with ${g.closedBy}, focus falls to <body>, so the next Tab ` +
      `restarts at the top of the document, ${g.n} opening(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!dropped.length) console.log('  every overlay opened handed focus back when it closed.');

/* The fifth question's own section. Two lists, because the difference between them is
   the whole point: a control below the fold that scrolling brings back is an ordinary
   tall dialog, and a control nothing can bring back is a form that cannot be finished. */
const stranded = group(
  overlays.filter((o) => o.reach?.short?.unreachable.length || o.reach?.here?.unreachable.length),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS WITH A CONTROL NOTHING CAN BRING INTO THE WINDOW: ${stranded.length} ` +
    `component(s), ${stranded.reduce((n, g) => n + g.n, 0)} opening(s)\n`,
);
for (const g of stranded) {
  const at = g.reach.here.unreachable.length ? g.reach.here : g.reach.short;
  const height = g.reach.here.unreachable.length ? HEIGHT : REACH_HEIGHT;
  console.log(
    `  ${title(g)} — ${at.unreachable.length} of its ${at.controls} control(s) stay outside ` +
      `a ${WIDTH}x${height} window after everything that can scroll has, the panel being ` +
      `${at.panel.height}px tall, ${g.n} opening(s)`,
  );
  console.log(where(g));
  for (const c of at.unreachable.slice(0, 4)) {
    console.log(`      ${c.control} at ${c.top}..${c.bottom}: « ${c.sample} »`);
  }
}
if (!stranded.length) {
  console.log(
    `  every control of every overlay opened could be brought into a ${WIDTH}x${REACH_HEIGHT} window.`,
  );
}

const belowTheFold = group(
  overlays.filter(
    (o) =>
      !o.reach?.short?.unreachable.length &&
      !o.reach?.here?.unreachable.length &&
      o.reach?.short?.outside.length,
  ),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS TALLER THAN A ${REACH_HEIGHT}px WINDOW, which is not a defect and is where ` +
    `one would appear: ${belowTheFold.length} component(s)\n`,
);
for (const g of belowTheFold) {
  console.log(
    `  ${title(g)} — ${g.reach.short.panel.height}px tall, ` +
      `${g.reach.short.outside.length} control(s) below the fold, all of them reachable by scrolling`,
  );
  console.log(where(g));
}
if (!belowTheFold.length) console.log(`  none: every overlay opened fits.`);

const notAsked = overlays.filter((o) => !o.reach?.short);
if (notAsked.length) {
  console.log(
    `\n  ${notAsked.length} opening(s) were not asked the short-window question: the overlay ` +
      `was gone by the time the window had been resized. Their silence above means nothing.`,
  );
}

const roleless = group(
  overlays.filter((o) => !o.declared),
  (o) => o.signature,
);
console.log(
  `\nOVERLAYS THAT DO NOT SAY WHAT THEY ARE: ${roleless.length} component(s), ` +
    `${roleless.reduce((n, g) => n + g.n, 0)} opening(s)\n`,
);
for (const g of roleless) {
  console.log(
    `  ${title(g)} — covers the page, holds ${g.focusables} focusable element(s), and ` +
      `carries no dialog, menu or listbox role, ${g.n} opening(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!roleless.length) console.log('  every overlay opened says what it is.');

console.log('\nEVERY OVERLAY THIS RUN OPENED, so a reader can see what it never reached\n');
for (const g of group(overlays, (o) => o.signature)) {
  console.log(
    `  ${title(g)}, ${g.n} opening(s), ${g.focusables} focusable element(s), ` +
      `role ${g.role ?? 'none'}${g.modal ? ' and aria-modal' : ''}, ` +
      `${g.inertBehind ? 'the page behind is out of the way' : 'the page behind is still there'}, ` +
      `Escape ${g.escapeCloses === null ? 'never tried, the walk closed it first' : g.escapeCloses ? 'closes it' : 'does nothing'}`,
  );
  console.log(where(g));
}
if (!overlays.length) {
  console.log('  none, which is a fact about this run before it is one about the app.');
}

const clicks = measured.reduce((n, r) => n + (r.clicks ?? 0), 0);
const left = new Set(measured.flatMap((r) => r.skipped ?? []));
console.log(
  `\n${measured.length} route(s) walked, ${clicks} control(s) pressed, ` +
    `${overlays.length} overlay(s) opened, ${group(overlays, (o) => o.signature).length} of them ` +
    `distinct. ${left.size} control signature(s) were left alone after ${TRIES_PER_SIGNATURE} ` +
    `route(s) opened nothing with them. A control this sweep never presses — anything behind ` +
    `a link, a drag, a hover or a second click — is in no line above.`,
);

if (writing) {
  const file = join(OUT_DIR, 'dialogs.json');
  await writeFile(
    file,
    JSON.stringify({ base: BASE, width: WIDTH, height: HEIGHT, results }, null, 2),
  );
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
