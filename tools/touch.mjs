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
 *    a link in a paragraph is as tall as its line and making it 44px would push the words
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
 * `contrast.mjs` and `a11y.mjs` so the four sweeps open the same panels the same way.
 *
 * Inside an overlay the measure is bounded to the panel, so the two hundred rows of
 * `/patrimoine/operations` are not measured a second time under the name of the dialog in front of
 * them, and an overlay whose signature was already measured on this screen is opened and
 * skipped. The hit test stays a question asked of the whole document: what takes a tap at
 * a point is whatever is painted there, panel or not.
 *
 * The page is not walked down in screenfuls in that mode, because a panel is not the page:
 * a fixed dialog does not move when the document scrolls, and a dialog that locks the
 * body's scroll answers no scroll at all, which left 61 of the 82 targets of the panels of
 * `/positions` unprobed. Each target is centred with `scrollIntoView` instead, which
 * scrolls whatever really scrolls around it — the panel's own `overflow-y-auto`, or the
 * document when the panel rides with it. What neither can bring into view is measured on
 * its box alone, like everything else unprobed.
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
import { installOverlayProbe, OVERLAY_DENY } from './lib/badlen-overlays.mjs';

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
/** Press the controls of each route and measure what they open, instead of the page. */
const OVERLAYS = process.env.OVERLAYS === '1';
/** How long an overlay gets to be drawn after the control that opens it was pressed. */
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

/* ------------------------------------------------------------- in the page -- */

/**
 * Measures every tappable thing on the page, walking it down in screenfuls.
 *
 * Everything here runs in the browser: hit-testing is `document.elementFromPoint`, which
 * has no equivalent outside it, and doing it one round trip per probe would take hours.
 *
 * With `scoped`, the tappable things are those of the overlay the walk has just opened
 * (`window.__dlg.overlay`) rather than those of the document, and the page is not scrolled:
 * see the `OVERLAYS=1` section at the top of this file. The hit test is unchanged, because
 * what takes a tap at a point is whatever the document paints there.
 */
function measureTargets([floor, scoped]) {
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

  // The panel, in the overlay mode, and the document otherwise. An overlay that closed
  // itself between the detection and this call leaves nothing to measure, and saying so
  // with an empty reading is the honest answer: no target, no finding.
  const root = scoped ? window.__dlg?.overlay : document;
  if (!root || (scoped && !root.isConnected)) {
    return { targets: 0, exempt, unprobed: 0, small: [], covered: [], declared: [] };
  }

  /**
   * A target inside a sentence, which both target-size criteria exempt by name: it is as
   * tall as its line, and a floor on it would space the words of the paragraph apart.
   *
   * Three things, and none of them is enough alone. Inline display is the first, and
   * it is nowhere near enough on its own: a Tailwind button is `inline-flex`, so every
   * icon button in this app answers yes. The block holding words that are not the target's
   * own is the second, and it is not enough either, because "the block" of a button in a
   * card header is the header, and a header holds a title. Between them they exempted six
   * of the eight controls of the page this sweep is proven on, planted defect included.
   *
   * The third is what "in a sentence" actually means: there are words *beside* the target,
   * in its own inline formatting context — a text node next to it, up to the block. A link
   * in a paragraph has one; a button in a flex row of elements has none, however inline it
   * is drawn, and its neighbours' words are in boxes of their own rather than in the run of
   * text the target interrupts.
   */
  const isInlineInText = (el) => {
    if (!getComputedStyle(el).display.startsWith('inline')) return false;
    const own = (el.textContent || '').trim().length;
    let block = el.parentElement;
    while (block && getComputedStyle(block).display.startsWith('inline')) {
      block = block.parentElement;
    }
    if (!block) return false;
    if ((block.textContent || '').trim().length <= own + 2) return false;
    for (let node = el.parentElement; node; node = node.parentElement) {
      const beside = [...node.childNodes].some(
        (child) => child.nodeType === 3 && (child.textContent || '').trim().length > 0,
      );
      if (beside) return true;
      if (node === block) break;
    }
    return false;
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
  for (const el of root.querySelectorAll(SELECTOR)) {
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
    const drawnLabel = (el.labels ? [...el.labels] : []).find((l) => {
      const r = l.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') {
      // A control drawn nowhere. Its label may still be the target, so this is only an
      // exemption when there is no label either.
      if (!drawnLabel) {
        exempt.invisible += 1;
        continue;
      }
    }
    // Asked of the label when there is one, because the label is then the target and the
    // question is about the target. A checkbox is `inline-block` and the words of its own
    // label sit right beside it, so asking the control exempts every `<label><input> …`
    // in the app — while the region a finger lands on is the whole label, which is
    // exactly what the floor is about.
    if (isInlineInText(drawnLabel ?? el)) {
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
   * on `/patrimoine/operations` as covered.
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
    // The 14px information mark, whose square is exactly 44px, is forty-one of those on
    // one page.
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
  //
  // Except with `scoped`: a panel is not the page. Scrolling the document does nothing to
  // a fixed dialog, and a dialog that locks the body's scroll answers no scroll at all, so
  // the screenful walk leaves everything below the first screen unprobed — 61 of the 82
  // targets of the panels of `/positions`, measured. What moves a panel's own content is
  // `scrollIntoView`, which scrolls whatever actually scrolls around the element: the
  // panel's inner `overflow-y-auto` when there is one, the document when the panel rides
  // with it, and nothing at all when neither can, which is then the honest answer.
  const wasScrolled = scrollY;
  const step = Math.max(200, Math.round(innerHeight * 0.8));
  const bottom = Math.max(document.documentElement.scrollHeight - innerHeight, 0);

  /** One reading of one element, if this screen holds it whole with `margin` to spare. */
  const attempt = (el, margin) => {
    const box = el.getBoundingClientRect();
    if (box.top < margin || box.bottom > innerHeight - margin) return;
    if (box.left < margin || box.right > innerWidth - margin) return;
    seenInView.add(el);
    const m = measure(el);
    if (!m.occluded) {
      measured.set(el, m);
      return;
    }
    // On screen, whole, and its own centre answers with something else: whatever that is
    // takes the tap. Kept rather than counted, because a target nothing can reach is a
    // defect of its own and not a measurement that failed.
    //
    // Unless it is scrolled out of a scroller it sits in (see `clippedOut`), which is not
    // an overlay at all: nothing is drawn there, and whatever the page answers with is
    // beside the scroller rather than on top of the control. Left to be measured on its
    // box alone, like anything else that never came fully into view.
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const at = document.elementFromPoint(cx, cy);
    if (at && at !== el && !at.contains(el) && !clippedOut(el, cx, cy)) {
      // The covering element is quoted, not just named. `div.fixed.z-10` is the shape of
      // half the app's backdrops and of every stray one a walk leaves behind it, and a
      // finding nobody can trace back to a file is a finding nobody can act on.
      coveredBy.set(el, {
        signature: named(at),
        sample: (at.outerHTML || '').replace(/\s+/g, ' ').slice(0, 120),
      });
    }
  };

  for (const margin of [floor, 0]) {
    // A page's first pass is the screenful walk above; everything else -- a panel, and the
    // page's own fallback pass -- centres each target before probing it.
    if (!scoped && margin === floor) {
      for (let y = 0; ; y += step) {
        window.scrollTo({ top: Math.min(y, bottom), left: 0, behavior: 'instant' });
        for (const el of candidates) {
          if (measured.has(el)) continue;
          attempt(el, margin);
        }
        if (y >= bottom) break;
      }
      continue;
    }
    for (const el of candidates) {
      if (measured.has(el)) continue;
      // Centred rather than merely brought into view, so the probe has room on every side
      // to walk out into: `elementFromPoint` answers null outside the viewport and a target
      // measured against an edge reads short.
      //
      // The fallback pass of a page walk needs it as much as a panel does, and that is what
      // it was missing: whatever the screenful walk never caught with the floor's worth of
      // room on each side was measured wherever the last scroll happened to leave it, edge
      // included, which is the very reading the first pass exists to avoid. Measured on
      // 2026-08-19: the "Grouper par type" switch of /patrimoine/<categorie> at 820x1180, whose
      // `::after` gives it a 46 x 45 tap square, came back 45 x 41 and a defect -- and did so
      // or not depending on the height of the page *above* it, that being what decides
      // whether any screenful holds it with 44 px to spare. Shortening a row therefore
      // reddened this sweep on a control nobody had touched. Centring costs one in-page
      // scroll per unmeasured target and can only give a target more room, never less, so a
      // short reading after it is a short target.
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      attempt(el, margin);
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
      const over = coveredBy.get(el);
      covered.push({
        signature: m.signature,
        by: over.signature,
        bySample: over.sample,
        sample: m.sample,
      });
    }
    measured.set(el, m);
  }
  if (!scoped) window.scrollTo({ top: wasScrolled, left: 0, behavior: 'instant' });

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
  const measurement = await page.evaluate(measureTargets, [FLOOR, false]);
  return { route, ...measurement };
}

/* ------------------------------------------- the measure, inside what opens -- */

/** Loads a route and marks the controls worth pressing. Shared by the walk below. */
async function openRouteForOverlays(page, route) {
  await page.goto(`${BASE}/${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  if (new URL(page.url()).pathname.startsWith('/connexion')) {
    throw new SessionLost(
      `/${route} sent the browser to /connexion: the session is gone. Stopping rather ` +
        `than opening the dialogs of the login form under every route name.`,
    );
  }
  const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
  if (!ready) return { ready: false, why };
  await page.waitForTimeout(200);
  await page.evaluate(installOverlayProbe);
  const prepared = await page.evaluate(
    ([deny, limit]) => window.__dlg.prepare(deny, limit),
    [OVERLAY_DENY, MAX_CANDIDATES],
  );
  return { ready: true, ...prepared };
}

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
  let opened = await openRouteForOverlays(page, route);
  if (!opened.ready) return { route, unmeasured: opened.why };

  const small = [];
  const covered = [];
  const declared = [];
  const found = [];
  const exempt = { inactive: 0, noPointer: 0, invisible: 0, inline: 0 };
  let targets = 0;
  let unprobed = 0;
  let clicks = 0;
  let repeats = 0;

  /**
   * Anything overlay-shaped still drawn, which the next press would be measured under.
   *
   * Asked before every press and not only after a close: a press that opened nothing this
   * walk could name leaves no overlay for the close to work on, and the page keeps it. What
   * that costs is not a stray panel in the report — it is measured targets read as
   * unreachable. The three lists of `/dashboard` came back covered, 21 targets, under a
   * `<div class="fixed inset-0 z-10">` measuring 299 by 844: the sidebar's account menu,
   * opened twenty presses earlier, too small to be detected as an overlay and carrying no
   * role and, at the time, no `aria-expanded` for the walk to put back. Opening one list by
   * hand and hit-testing its entries answers with the entries, every time.
   *
   * Two shapes, because the second is what the first missed. A panel with an overlay role
   * is the declared case. The other is the click-catcher every disclosure in this app lays
   * behind its panel: an element with no children, positioned, covering a quarter of the
   * screen or more. That is precisely the thing that takes a tap meant for something else,
   * whether or not anything nearby says what it is.
   */
  const stillOpen = () =>
    page.evaluate(() => {
      const OVERLAY =
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';
      for (const el of document.querySelectorAll(OVERLAY)) {
        if (el.checkVisibility()) return true;
      }
      for (const el of document.body.querySelectorAll('div:empty, span:empty')) {
        const style = getComputedStyle(el);
        if (style.position !== 'fixed' && style.position !== 'absolute') continue;
        if (style.pointerEvents === 'none' || !el.checkVisibility()) continue;
        const box = el.getBoundingClientRect();
        if (box.width * box.height >= innerWidth * innerHeight * 0.25) return true;
      }
      return false;
    });

  for (const candidate of opened.candidates) {
    const history = tried.get(candidate.signature) ?? { tries: 0, opened: 0 };
    if (history.opened === 0 && history.tries >= TRIES_PER_SIGNATURE) continue;

    if (await stillOpen()) {
      opened = await openRouteForOverlays(page, route);
      if (!opened.ready) return { route, unmeasured: opened.why };
    }
    const before = page.url();
    const click = await page.evaluate((s) => window.__dlg.press(s), candidate.signature);
    if (click.gone) continue;
    clicks += 1;
    history.tries += 1;
    tried.set(candidate.signature, history);
    await page.waitForTimeout(OPEN_WAIT);

    const overlay = await page.evaluate(() => window.__dlg.detect()).catch(() => null);
    if (!overlay) {
      if (page.url() !== before) {
        opened = await openRouteForOverlays(page, route);
        if (!opened.ready) return { route, unmeasured: opened.why };
      } else {
        await page.evaluate(() => window.__dlg.restoreIfToggled());
      }
      continue;
    }
    history.opened += 1;
    tried.set(candidate.signature, history);

    if (seen.has(overlay.signature)) {
      repeats += 1;
    } else {
      seen.add(overlay.signature);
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

    // Closed the way the overlay sweep closes one, and for the same reason: the next
    // candidate is pressed on the page this leaves behind.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    let state = await page.evaluate(() => window.__dlg.afterClose());
    if (!state.closed) {
      const closer = await page.evaluate(() => window.__dlg.focusCloser());
      if (closer) {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(250);
        state = await page.evaluate(() => window.__dlg.afterClose());
      }
    }
    // Closed is not the same as nothing left open: `afterClose` speaks for the panel this
    // press opened, and `stillOpen` for the page it leaves behind.
    if (state.closed && !(await stillOpen())) {
      opened = await page
        .evaluate(
          ([deny, limit]) => window.__dlg.prepare(deny, limit),
          [OVERLAY_DENY, MAX_CANDIDATES],
        )
        .then((prepared) => ({ ...opened, ...prepared }));
    } else {
      opened = await openRouteForOverlays(page, route);
      if (!opened.ready) return { route, unmeasured: opened.why };
    }
  }

  return {
    route,
    targets,
    unprobed,
    exempt,
    small,
    covered,
    declared,
    overlays: found,
    clicks,
    repeats,
  };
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
      console.log(`${discovered.length} address(es) discovered under /patrimoine:`);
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
