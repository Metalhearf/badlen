/**
 * The in-page half of the touch sweeps, shared by `touch.mjs` (the application) and
 * `docs-touch.mjs` (the documentation site), so a target is the same size on both halves.
 */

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
export function measureTargets([floor, scoped]) {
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
    // A legend row lit by `useActiveSegment`, which a tap reaches through its hover.
    '[data-segment]:not(svg *)',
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
   * in its own inline formatting context, a text node next to it up to the block. A link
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
   * markup next to the control, as `data-touch-exempt="…"` carrying the reason, and every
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
    // A code block focusable so a keyboard can scroll it: a finger swipes it, never taps it.
    const scroller =
      el.matches('[role="region"]') && !el.matches(SELECTOR.replace(/, \[tabindex\]/, ''));
    if (style.pointerEvents === 'none' || scroller) {
      exempt.noPointer += 1;
      continue;
    }
    const box = el.getBoundingClientRect();
    const drawnLabel = (el.labels ? [...el.labels] : []).find((l) => {
      const r = l.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    // A skip link is clipped to nothing until a keyboard focuses it.
    const clipped = style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)';
    if (box.width === 0 || box.height === 0 || style.visibility === 'hidden' || clipped) {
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
    // in the app, while the region a finger lands on is the whole label, which is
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
   * instead. The operations list on the phone is the shape of it: two hundred records
   * inside a `max-h-[32rem] overflow-y-auto`, and the card's own footer is what is at the
   * centre of the record fifty rows down. Scrolling the page never brings that record
   * back; only scrolling the list does, which is the visitor's to do and not the sweep's.
   *
   * The check has to be the ancestor chain rather than "is the answer my ancestor": the
   * footer is the scroller's *sibling*, so the narrower test read four reachable controls
   * on `/operations` as covered.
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
    // One pixel at a time, and that is not a detail: at two, a hit area of exactly 36px
    // reads as 34 and every control given the floor by an overlay comes back a defect.
    // The 14px information mark, whose `::after` square only just clears the floor, is
    // forty-one of those on one page.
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

  /** The largest square that fits: the one number the 36px floor is asked of. */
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
     * sticky header, an overlay that has nothing to do with the control. */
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
    // The floor asks for 36 in both directions, so the best reading is the one whose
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
  // takes whatever is left on the old terms, since a target taller than a screen has no
  // pass that could give it that margin and its reading is a floor on the truth anyway.
  //
  // Except with `scoped`: a panel is not the page. Scrolling the document does nothing to
  // a fixed dialog, and a dialog that locks the body's scroll answers no scroll at all, so
  // the screenful walk leaves everything below the first screen unprobed, which on a
  // long panel is most of its targets. What moves a panel's own content is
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
    // A page's first pass is the screenful walk above; everything else, a panel, and the
    // page's own fallback pass, centres each target before probing it.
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
      // Without centring, a target's reading depends on the height of the page ABOVE it,
      // that being what decides whether any screenful holds it with 36 px to spare: a
      // control whose `::after` gives it a 46 x 45 tap square comes back 45 x 41 and a
      // defect, and shortening a row somewhere else is enough to flip it. Centring costs
      // one in-page scroll per unmeasured target and can only give a target more room,
      // never less, so a short reading after it is a short target.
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
