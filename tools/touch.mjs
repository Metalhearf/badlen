/**
 * Touch-target sweep: how big every tappable thing really is, on a device with a finger.
 *
 * The house rule is a 44px floor asked for by the pointer (`pointer-coarse:min-h-11`, held
 * by `apps/web/src/test/touchFloor.test.ts`). That test reads the sources: it proves the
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
 * each element is measured on the first screenful that holds it whole. Twice down, and the
 * first pass asks for the floor's worth of room on every side of the box: outside the
 * viewport `elementFromPoint` answers null, which the probe cannot tell apart from
 * "something else is there", so a 14px mark measured two pixels below the top of the screen
 * reads 45 x 36 where the same mark reads 46 everywhere else. What never came into view
 * (a row inside a horizontal scroller, mostly) is measured on its box alone and counted
 * separately: its size is a floor on the truth, never an overstatement.
 *
 * ## What is not a finding
 *
 *  - **An inactive control.** `disabled` and `aria-disabled` accept no pointer action.
 *  - **`pointer-events: none`.** Same, by CSS.
 *  - **An inline target.** WCAG 2.5.5 and 2.5.8 both exempt a target inside a sentence:
 *    a link in a paragraph is as tall as its line and making it 44px would push the words
 *    apart. Detected as an inline-displayed element sharing its block with other text.
 *  - **A target with no visible box**, which no pointer can reach anyway.
 *
 * The undersized ones that remain are reported with the distance to their nearest
 * neighbour, because a small control alone in a corner and a small control in a row of
 * five are not the same risk, and WCAG 2.5.8 makes exactly that distinction.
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
  SessionLost,
  signInOnce,
  STATIC_ROUTES,
  waitForContent,
} from './lib/badlen-page.mjs';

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
const ROUTES_OVERRIDE = process.env.ROUTES ? process.env.ROUTES.split(',') : null;
/** The floor, in CSS pixels. 44 is the house rule and WCAG 2.5.5. */
const FLOOR = Number(process.env.FLOOR ?? 44);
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

/* ------------------------------------------------------------- in the page -- */

/**
 * Measures every tappable thing on the page, walking it down in screenfuls.
 *
 * Everything here runs in the browser: hit-testing is `document.elementFromPoint`, which
 * has no equivalent outside it, and doing it one round trip per probe would take hours.
 */
function measureTargets(floor) {
  const SELECTOR = [
    'a[href]',
    'area[href]',
    'button',
    'input',
    'select',
    'textarea',
    'summary',
    '[tabindex]',
    '[role="button"]',
    '[role="link"]',
    '[role="tab"]',
    '[role="switch"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="menuitem"]',
    '[role="menuitemcheckbox"]',
    '[role="menuitemradio"]',
    '[role="option"]',
    '[role="slider"]',
  ].join(', ');

  /** The classes that say what a component is, with the geometry ones dropped. */
  const named = (el) => {
    const cls = typeof el.className === 'string' ? el.className : (el.className?.baseVal ?? '');
    const keep = cls
      .split(/\s+/)
      .filter(
        (c) =>
          c &&
          !/^(?:[a-z-]*:)*(?:m|p|w|h|gap|flex|grid|text|bg|border|rounded|shadow|opacity|inset|min|max|space|leading|tracking|justify|items|self|col|row|order|overflow|transition|duration|ease|animate|hover|focus|active|disabled|group|sr)[-[]/.test(
            c,
          ),
      )
      .slice(0, 3)
      .join('.');
    const said = el.getAttribute?.('type')
      ? `[type=${el.getAttribute('type')}]`
      : el.getAttribute?.('role')
        ? `[role=${el.getAttribute('role')}]`
        : '';
    return `${el.tagName.toLowerCase()}${keep ? '.' + keep : ''}${said}`;
  };

  const exempt = { inactive: 0, noPointer: 0, invisible: 0, inline: 0 };

  /**
   * A target inside a sentence, which both target-size criteria exempt by name: it is as
   * tall as its line, and a floor on it would space the words of the paragraph apart.
   * Inline display is half of it; the other half is that the block it sits in holds text
   * that is not the target's own, which is what makes it part of a sentence rather than
   * an inline-drawn button standing alone.
   */
  const isInlineInText = (el) => {
    if (!getComputedStyle(el).display.startsWith('inline')) return false;
    const own = (el.textContent || '').trim().length;
    let block = el.parentElement;
    while (block && getComputedStyle(block).display.startsWith('inline')) {
      block = block.parentElement;
    }
    if (!block) return false;
    return (block.textContent || '').trim().length > own + 2;
  };

  /**
   * The one exemption a page is allowed to claim for itself, and it has to say why.
   *
   * WCAG 2.5.5 lets a small control pass when the same function is available from another
   * control on the same page that does meet the floor: a stepper beside a number field is
   * the shape of it, since typing the figure is the same act. That is a fact about a pair
   * of controls, not something a sweep can read off one of them, so it is written in the
   * markup next to the control — `data-touch-exempt="…"` carrying the reason — and every
   * claim is printed in the report. An exemption nobody can see is how a sweep goes quiet.
   */
  const declared = [];

  const candidates = [];
  for (const el of document.querySelectorAll(SELECTOR)) {
    if (el.tagName === 'INPUT' && el.type === 'hidden') continue;
    const claim = el.closest('[data-touch-exempt]');
    if (claim) {
      declared.push({ signature: named(el), why: claim.getAttribute('data-touch-exempt') });
      continue;
    }
    if (el.hasAttribute('tabindex') && Number(el.getAttribute('tabindex')) < 0) {
      // Out of the tab order says nothing about the pointer, so a negative tabindex is
      // only dropped when it is *all* the element has: a `<div tabindex="-1">` is a focus
      // holder, a `<button tabindex="-1">` is still a button under a finger.
      if (!el.matches(SELECTOR.replace(/, \[tabindex\]/, ''))) continue;
    }
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') {
      exempt.inactive += 1;
      continue;
    }
    if (el.closest('[inert]')) {
      exempt.inactive += 1;
      continue;
    }
    const style = getComputedStyle(el);
    if (style.pointerEvents === 'none') {
      exempt.noPointer += 1;
      continue;
    }
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') {
      // A control drawn nowhere. Its label may still be the target, so this is only an
      // exemption when there is no label either.
      const viaLabel = (el.labels ? [...el.labels] : []).some((l) => {
        const r = l.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (!viaLabel) {
        exempt.invisible += 1;
        continue;
      }
    }
    if (isInlineInText(el)) {
      exempt.inline += 1;
      continue;
    }
    candidates.push(el);
  }

  /**
   * True when the element is scrolled out of the visible part of a scroller it sits in.
   *
   * Not a defect and not an overlay: a scroller shows a window onto its content and the
   * rest is simply not drawn, so the page rightly answers with whatever is painted there
   * instead. The operations list on the phone is the shape of it — two hundred records
   * inside a `max-h-[32rem] overflow-y-auto`, and the card's own footer is what is at the
   * centre of the record fifty rows down. Scrolling the page never brings that record
   * back; only scrolling the list does, which is the visitor's to do and not the sweep's.
   *
   * The check has to be the ancestor chain rather than "is the answer my ancestor": the
   * footer is the scroller's *sibling*, so the narrower test read four reachable controls
   * on `/transactions` as covered.
   */
  const clippedOut = (el, x, y) => {
    for (let n = el.parentElement; n; n = n.parentElement) {
      const style = getComputedStyle(n);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const r = n.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return true;
    }
    return false;
  };

  /** True when a point lands on the element, on something inside it, or on its label. */
  const hits = (el, x, y) => {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
    const at = document.elementFromPoint(x, y);
    if (!at) return false;
    if (at === el || el.contains(at)) return true;
    const label = at.closest?.('label');
    if (label && (label.control === el || el.contains(label.control))) return true;
    return false;
  };

  /**
   * How far the element takes a tap, from its own centre outward.
   *
   * Grows the box a step at a time in each direction for as long as the hit test still
   * answers with the element, which is what picks up an `::after` overlay stretching past
   * the border box. Bounded: past the floor, a target is large enough and the exact figure
   * changes nothing.
   */
  const hitArea = (el, box) => {
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    if (!hits(el, cx, cy)) return null;
    // One pixel at a time, and that is not a detail: at two, a hit area of exactly 44px
    // reads as 42 and every control given the floor by an overlay comes back a defect.
    // The first run of this file measured the 14px information mark's 44px square that
    // way and reported all forty-one of them as too small on one page.
    const STEP = 1;
    const LIMIT = floor;
    let left = box.left;
    let right = box.right;
    let top = box.top;
    let bottom = box.bottom;
    while (box.left - left < LIMIT && hits(el, left - STEP, cy)) left -= STEP;
    while (right - box.right < LIMIT && hits(el, right + STEP, cy)) right += STEP;
    while (box.top - top < LIMIT && hits(el, cx, top - STEP)) top -= STEP;
    while (bottom - box.bottom < LIMIT && hits(el, cx, bottom + STEP)) bottom += STEP;
    return { width: right - left, height: bottom - top, left, right, top, bottom };
  };

  /** The largest square that fits: the one number the 44px floor is asked of. */
  const inscribed = (r) => (r ? Math.min(r.width, r.height) : 0);

  const measured = new Map();
  /** Elements that came into view whole at least once, so a failed probe means covered. */
  const seenInView = new Set();
  /** What took the tap instead, for the ones whose own centre answers with something else. */
  const coveredBy = new Map();
  const measure = (el) => {
    const box = el.getBoundingClientRect();
    const options = [{ how: 'its own box', rect: box }];
    /** What the probe should walk out from: the label, when the control itself is drawn
     * nowhere. A `<input type="file" class="hidden">` has a box of nothing at the corner
     * of the document, so probing it asks the page what is at 0,0 and comes back with the
     * sticky header — an overlay that has nothing to do with the control. */
    let from = el;
    let fromBox = box;
    for (const label of el.labels ? [...el.labels] : []) {
      const r = label.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        options.push({ how: 'its label', rect: r });
        if (box.width === 0 || box.height === 0) {
          from = label;
          fromBox = r;
        }
      }
    }
    const area = hitArea(from, fromBox);
    if (area) options.push({ how: 'its hit area', rect: area });
    // A label bigger than the control is the target; so is an overlay bigger than both.
    // The floor asks for 44 in both directions, so the best reading is the one whose
    // smaller side is largest, never the one with the largest area.
    options.sort((a, b) => inscribed(b.rect) - inscribed(a.rect));
    const best = options[0];
    return {
      signature: named(el),
      width: Math.round(best.rect.width * 10) / 10,
      height: Math.round(best.rect.height * 10) / 10,
      how: best.how,
      probed: area !== null,
      occluded: area === null,
      sample: (el.outerHTML || '').replace(/\s+/g, ' ').slice(0, 170),
      // Kept for the crowding figure below, in page coordinates so scrolling cannot
      // move it between two readings.
      page: {
        left: best.rect.left + scrollX,
        top: best.rect.top + scrollY,
        right: best.rect.right + scrollX,
        bottom: best.rect.bottom + scrollY,
      },
    };
  };

  // Down the page a screenful at a time: `elementFromPoint` only answers inside the
  // viewport, so an element is measured on the first screen that holds it whole.
  //
  // Twice down, and the first pass asks for more room than the box: the probe walks out
  // as far as the floor past every edge, and outside the viewport `elementFromPoint`
  // answers null, which the walk cannot tell from "something else is there". A 14px mark
  // measured two pixels below the top of the screen therefore reads 45 x 36 and comes
  // back a defect on a page where the same mark reads 46 everywhere else. So the first
  // pass only measures what has the floor's worth of room on each side, and the second
  // takes whatever is left on the old terms — a target taller than a screen has no pass
  // that could give it that margin, and its reading is a floor on the truth either way.
  const wasScrolled = scrollY;
  const step = Math.max(200, Math.round(innerHeight * 0.8));
  const bottom = Math.max(document.documentElement.scrollHeight - innerHeight, 0);
  for (const margin of [floor, 0]) {
    for (let y = 0; ; y += step) {
      window.scrollTo({ top: Math.min(y, bottom), left: 0, behavior: 'instant' });
      for (const el of candidates) {
        if (measured.has(el)) continue;
        const box = el.getBoundingClientRect();
        if (box.top < margin || box.bottom > innerHeight - margin) continue;
        if (box.left < margin || box.right > innerWidth - margin) continue;
        seenInView.add(el);
        const m = measure(el);
        if (!m.occluded) measured.set(el, m);
        else {
          // On screen, whole, and its own centre answers with something else: whatever
          // that is takes the tap. Kept rather than counted, because a target nothing can
          // reach is a defect of its own and not a measurement that failed.
          //
          // Unless it is scrolled out of a scroller it sits in (see `clippedOut`), which
          // is not an overlay at all: nothing is drawn there, and whatever the page
          // answers with is beside the scroller rather than on top of the control. Left
          // to be measured on its box alone, like anything else never fully in view.
          const cx = box.left + box.width / 2;
          const cy = box.top + box.height / 2;
          const at = document.elementFromPoint(cx, cy);
          if (at && at !== el && !at.contains(el) && !clippedOut(el, cx, cy)) {
            coveredBy.set(el, named(at));
          }
        }
      }
      if (y >= bottom) break;
    }
  }
  // Whatever never came into view whole, or was covered wherever it did: its own box is
  // all there is, and that is a floor on the truth rather than a claim about it.
  let unprobed = 0;
  const covered = [];
  for (const el of candidates) {
    if (measured.has(el)) continue;
    const m = measure(el);
    unprobed += 1;
    if (seenInView.has(el) && coveredBy.has(el)) {
      covered.push({ signature: m.signature, by: coveredBy.get(el), sample: m.sample });
    }
    measured.set(el, m);
  }
  window.scrollTo({ top: wasScrolled, left: 0, behavior: 'instant' });

  const all = [...measured.values()];
  // How close the nearest other target is, edge to edge. WCAG 2.5.8 lets an undersized
  // target pass when nothing else is within reach of the same finger, and a lone control
  // and one in a row of five are not the same risk even under a stricter floor.
  const gap = (a, b) => {
    const dx = Math.max(a.page.left - b.page.right, b.page.left - a.page.right, 0);
    const dy = Math.max(a.page.top - b.page.bottom, b.page.top - a.page.bottom, 0);
    return Math.round(Math.hypot(dx, dy));
  };
  const small = [];
  for (const m of all) {
    if (m.width >= floor && m.height >= floor) continue;
    let nearest = Infinity;
    for (const other of all) {
      if (other === m) continue;
      nearest = Math.min(nearest, gap(m, other));
      if (nearest === 0) break;
    }
    small.push({ ...m, nearest: nearest === Infinity ? null : nearest, page: undefined });
  }
  return { targets: all.length, exempt, unprobed, small, covered, declared };
}

/* -------------------------------------------------------------- the measure -- */

async function measureRoute(page, route) {
  await page.goto(`${BASE}/${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  if (new URL(page.url()).pathname.startsWith('/connexion')) {
    throw new SessionLost(
      `/${route} sent the browser to /connexion: the session is gone. Stopping rather ` +
        `than measuring the login form under every route name.`,
    );
  }
  const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
  if (!ready) return { route, unmeasured: why };
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(300);
  const measurement = await page.evaluate(measureTargets, FLOOR);
  return { route, ...measurement };
}

/* ------------------------------------------------------------------ run it -- */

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
      console.log(`${discovered.length} address(es) discovered under /comptes:`);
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

    for (const [index, route] of routes.entries()) {
      const label = route || 'dashboard';
      process.stdout.write(`[${viewport.label} ${index + 1}/${routes.length}] /${label} `);
      const result = await measureRoute(page, route);
      results.push({ ...result, viewport: viewport.label });
      if (result.unmeasured) console.log(`: NOT MEASURED, ${result.unmeasured}`);
      else {
        console.log(
          `: ${result.targets} target(s), ${result.small.length} under ${FLOOR}px ` +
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

/* ------------------------------------------------------------- the report -- */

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

const measured = results.filter((r) => !r.unmeasured);
const small = group(
  measured.flatMap((r) =>
    r.small.map((x) => ({ ...x, route: r.route || 'dashboard', viewport: r.viewport })),
  ),
  (x) => x.signature,
);

console.log(
  `\nTARGETS UNDER ${FLOOR}px: ${small.length} component(s), ` +
    `${small.reduce((n, g) => n + g.n, 0)} target(s)\n`,
);
for (const g of small) {
  console.log(
    `  ${g.signature} — ${g.width} x ${g.height} px (measured on ${g.how}), ` +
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
  (x) => `${x.signature}|${x.by}`,
);
console.log(
  `\nTARGETS SOMETHING ELSE TAKES THE TAP FOR: ${covered.length} component(s), ` +
    `${covered.reduce((n, g) => n + g.n, 0)} target(s)\n`,
);
for (const g of covered) {
  console.log(`  ${g.signature} — its own centre answers with ${g.by}, ${g.n} target(s)`);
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
  (x) => `${x.signature}|${x.why}`,
);
console.log(
  `\nEXEMPTIONS THE MARKUP CLAIMS (data-touch-exempt): ${declared.length} claim(s), ` +
    `${declared.reduce((n, g) => n + g.n, 0)} target(s) left unmeasured\n`,
);
for (const g of declared) {
  console.log(`  ${g.signature} — « ${g.why} », ${g.n} target(s)`);
  console.log(
    `      ${g.routes.size} route(s) at ${[...g.viewports].join(' and ')}: ` +
      `${[...g.routes].slice(0, 5).join(', ')}${g.routes.size > 5 ? ', …' : ''}`,
  );
}
if (!declared.length) console.log('  the app claims none.');

const sum = (key) => measured.reduce((n, r) => n + (r[key] ?? 0), 0);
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
    `${exempt.inline} inline in a sentence. A menu that is closed and a dialog that is not ` +
    `open draw nothing, so they are in no line above.`,
);

if (writing) {
  const file = join(OUT_DIR, 'touch.json');
  await writeFile(file, JSON.stringify({ base: BASE, floor: FLOOR, results }, null, 2));
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
