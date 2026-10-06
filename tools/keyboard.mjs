/**
 * Keyboard sweep: what a visitor without a mouse can see, reach and escape on every page.
 *
 * The other sweeps of this run measure a page at rest. This one presses a key: it
 * walks every route with `Tab` alone, from the top of the document to the end of it, and
 * says what happened at each stop. Four of the things it looks for are facts, not
 * opinions: whether taking focus changed anything at all on screen (WCAG 2.4.7), whether
 * the focused element is drawn anywhere a visitor can see (2.4.11), whether the walk can
 * come back out of where it went (2.1.2), and whether the order of the stops follows the
 * order of the page (2.4.3).
 *
 * ## Why the browser presses the key
 *
 * Sequential focus navigation is not a DOM query. `Tab` skips a `tabindex="-1"`, an
 * `inert` subtree, a `visibility: hidden`, a box of no size, a `disabled`, a closed
 * `<details>`, and it obeys positive `tabindex` values before everything else. Every
 * hand-rolled version of that list is a source of stops that do not exist and of stops it
 * never mentions. So the order measured here is the order Chromium walks, one real
 * `Tab` at a time, and the DOM list is used for exactly one thing: naming what the walk
 * never reached.
 *
 * ## How "the focus is visible" is measured
 *
 * Not by looking for an outline. A ring in this app can be an `outline`, a `box-shadow`, a
 * background change, a `::after` on the element, or something a parent draws with
 * `focus-within` or a child with `group-focus-visible`. Reading one property would report
 * every other shape as a defect.
 *
 * So the question asked is the weakest one that is still a fact, and it is asked of the
 * pixels: the stop is photographed focused, blurred, photographed again, and focus is
 * handed back. Two identical images mean that region is unchanged by focus, which is a
 * focus indicator that does not exist. It cannot say a ring is *good enough* (3:1 against
 * its surroundings is the contrast sweep's business), only that there is one.
 *
 * A computed style cannot answer it. Tailwind v4 writes `outline-none` as
 * `--tw-outline-style: none` over a registered property whose initial value is `solid`, so
 * taking focus changes a custom property, paints nothing, and every style hash of every stop
 * differs, on every stop of every route. A style that changes is not a pixel that changes,
 * and only one of the two is the criterion.
 *
 * The blur happens between the two shots, in the same task, rather than in a second pass
 * over the page: between two passes React re-renders, a query answers and a number
 * changes, and a difference found that way says nothing about focus.
 *
 * ## What it reports
 *
 *  - **A stop that changes nothing on screen**: the two photographs above, identical.
 *  - **A stop drawn nowhere**: focused, and its box is empty or entirely outside the
 *    viewport after the browser has scrolled to it.
 *  - **A stop behind something else**: every point of its visible box answers with an
 *    element that is neither itself, nor one of its descendants, nor one of its ancestors.
 *    An ancestor answering is a scroller clipping it, not an overlay.
 *  - **A trap or a dead end**: the walk returns to a stop it has already visited before
 *    reaching the end of the document, or `Tab` leaves focus where it was.
 *  - **A stop that goes backwards**: the next stop precedes the previous one in the
 *    document, which is the shape a positive `tabindex` and a portal both have.
 *  - **Focusable in the DOM, never reached**: an element the DOM says a tab can land on,
 *    still drawn at the end of the walk, that no `Tab` ever reached.
 *  - **A control a mouse can press and a tab cannot reach**: the one question above that is
 *    not about a stop, because it is about what never becomes one. See `mouseOnly()`.
 *
 * ## What a click opens: `OVERLAYS=1`
 *
 * Everything above is a page nobody has touched. A dialog that is not open draws nothing,
 * so the ring of its Cancel button, the ring of its fields and the order of its stops are
 * in no line of the report. With `OVERLAYS=1` the run presses the controls of each route
 * with the walk `lib/badlen-overlays.mjs` shares with the other sweeps, and asks the
 * same questions of the panel that appeared, its stops only.
 *
 * Whether focus is *held* inside an open dialog, whether `Escape` closes it and whether the
 * trigger gets its focus back stay `dialogs.mjs`'s questions. This mode asks the one that
 * sweep never asks: once inside, can a visitor *see* where they are.
 *
 * Two things are done differently inside a panel, and both are forced by the panel:
 *
 *  - The second photograph moves focus to another control **of the same panel** rather than
 *    blurring, whenever there is one out of frame. The home-made dropdown closes when focus
 *    leaves it (that is what makes it a good dropdown), so a `blur()` between the two shots
 *    photographs the page the list was floating over.
 *  - The panel itself is walked over rather than photographed. Eight dialogs take focus on
 *    open through `useDialogFocus`, on a container that carries `tabindex="-1"` and exists
 *    to be read out by a screen reader; it is not a control a visitor tabs to, and asking it
 *    for a focus ring would report the hook that fixed the keyboard as eight defects.
 *
 * ## What it cannot see
 *
 * Without `OVERLAYS=1`: a dialog that is not open, a menu that is closed, and therefore the
 * two questions those ask: whether focus is held inside them while they are open, and
 * whether it is handed back to the trigger when they close.
 *
 * An indicator drawn more than twelve pixels away from the stop and from whatever label
 * activates it: the photograph is framed on the control, so a ring drawn at the other end
 * of the page is outside it.
 *
 * A control the demo account draws behind its read-only veil. The veil is `[inert]`, which
 * is the right answer and is skipped everywhere in this file, so a control that only a real
 * account reaches is measured only by a run signed in as one (`BADLEN_USER`, on an instance
 * started without `DEMO_SEED_ENABLED`). The import control that `mouseOnly()` was written
 * for is exactly that, and a demo-seeded run is silent about it however broken it is.
 *
 * The blinking caret of a focused text field, which is suppressed for the photographs so
 * that they compare the indicator the app draws rather than the phase of a 500 ms blink.
 * A field holding text is nevertheless never reported: tabbing into one selects its value,
 * and that highlight is a change on screen, drawn by the browser rather than by the app.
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
  signInOnce,
  STATIC_ROUTES,
  waitForContent,
  waitForStillness,
} from './lib/badlen-page.mjs';
import { eachOverlay, openRouteForOverlays } from './lib/badlen-overlays.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'keyboard-out');
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
const ROUTES_OVERRIDE = process.env.ROUTES ? process.env.ROUTES.split(',') : null;
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/**
 * How many `Tab` presses a single route is worth. The transactions table alone is two
 * hundred rows of four controls, so this is a ceiling on the walk and not a guess at its
 * length: a route that hits it is printed as truncated rather than reported as finished.
 */
const MAX_STOPS = Number(process.env.MAX_STOPS ?? 1500);
/**
 * How many times one component is photographed focused and unfocused, per route. Whether a
 * focus ring exists is a fact about a component; the two hundred rows of the operations
 * table are the same four controls, and photographing each of them would be four hundred
 * pairs of screenshots for four answers.
 */
const PHOTOS_PER_SIGNATURE = Number(process.env.PHOTOS_PER_SIGNATURE ?? 2);
/** Press the controls of each route and walk what they open, instead of the page. */
const OVERLAYS = process.env.OVERLAYS === '1';
/** At most how long an overlay is given to appear, or to close. A ceiling, never a wait. */
const OPEN_WAIT = Number(process.env.OPEN_WAIT ?? 350);
/** Controls pressed per route, at most. Eighty covers every page of this app. */
const MAX_CANDIDATES = Number(process.env.MAX_CANDIDATES ?? 80);
/** A control that has never opened anything is pressed on this many routes, then dropped. */
const TRIES_PER_SIGNATURE = Number(process.env.TRIES_PER_SIGNATURE ?? 2);
/**
 * How many `Tab` presses one open panel is worth.
 *
 * A ceiling and not a guess: a walk inside a dialog ends on its own by cycling back to a
 * stop it has already seen. The biggest dialog of this app is under twenty stops, and the
 * biggest panel of any kind is the category list of `/operations`, whose 107 options are
 * 107 stops. At 60 this cut both category lists in half and then filed the options it had
 * not reached as options a `Tab` cannot reach, which is the difference between a defect and
 * a ceiling. A panel that hits this is printed as cut short, and its unreached controls are
 * not a finding.
 */
const MAX_PANEL_STOPS = Number(process.env.MAX_PANEL_STOPS ?? 150);

/* ------------------------------------------------------------- in the page, */

/**
 * Kills transitions, marks every element the DOM believes is focusable, and resets the
 * page's idea of where a `Tab` should start.
 *
 * The transitions are killed for the same reason the contrast sweep kills them: this file
 * photographs a control within a millisecond of a focus change, and thirty-six components
 * of this app answer a focus change with a 160 ms fade. A photograph taken halfway through
 * one is neither the focused state nor the unfocused one.
 *
 * With `scoped`, all of that is done to the overlay the shared walk has just opened
 * (`window.__dlg.overlay`) rather than to the document: only its own focusables are marked,
 * and the walk that follows is over as soon as a `Tab` leaves it. Two differences and no
 * others, so that what is asked of a panel is what is asked of a page.
 */
function prepareWalk(scoped) {
  const root = scoped ? window.__dlg?.overlay : document;
  if (!root || (scoped && !root.isConnected)) return { gone: true, focusable: 0, positive: [] };
  if (!document.getElementById('keyboard-sweep-still')) {
    const style = document.createElement('style');
    style.id = 'keyboard-sweep-still';
    // The caret goes with them, and for a reason of its own. Chrome paints a blinking text
    // cursor in a focused field, so two photographs of the same field 500 ms apart differ
    // by the caret alone and the measurement would be a coin toss. Suppressed, what the
    // two photographs compare is the indicator *this app* draws, which is the only one it
    // can be asked to fix; the report says so where it matters, because a caret is a real
    // mark of focus for a reader of a text field and WCAG names it as one.
    style.textContent =
      '*, *::before, *::after { transition: none !important; animation: none !important; ' +
      'caret-color: transparent !important; }';
    document.head.appendChild(style);
  }

  const FOCUSABLE =
    'a[href], area[href], button, input, select, textarea, summary, [tabindex], audio[controls], video[controls], [contenteditable=""], [contenteditable="true"]';

  /**
   * The one radio of a named group a `Tab` can land on.
   *
   * A radio group is one stop, not one per button: the tab order holds the checked radio,
   * or the first one when none is checked, and the arrow keys move within the group. Every
   * other radio of the group is reachable by keyboard and is not a tab stop, so listing
   * them as focusable turns a correctly built group into a "never reached by a tab"
   * finding. The sealed-backup radio of `/reglages/donnees` was exactly that.
   */
  const groups = new Map();
  for (const radio of root.querySelectorAll('input[type="radio"][name]')) {
    const list = groups.get(radio.name) ?? [];
    list.push(radio);
    groups.set(radio.name, list);
  }
  const skipped = new Set();
  for (const list of groups.values()) {
    const stop = list.find((r) => r.checked) ?? list[0];
    for (const r of list) if (r !== stop) skipped.add(r);
  }

  let marks = 0;
  const positive = [];
  for (const el of root.querySelectorAll(FOCUSABLE)) {
    if (el.disabled) continue;
    if (skipped.has(el)) continue;
    const tabindex = el.getAttribute('tabindex');
    if (tabindex !== null && Number(tabindex) < 0) continue;
    if (el.closest('[inert]')) continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;
    // Read before the mark is written, so the report quotes the element as the app ships
    // it and not as this file left it.
    if (tabindex !== null && Number(tabindex) > 0) {
      positive.push({
        tabindex: Number(tabindex),
        sample: (el.outerHTML || '').replace(/\s+/g, ' ').slice(0, 160),
      });
    }
    el.setAttribute('data-kb-known', String(marks));
    marks += 1;
  }

  window.__kbScope = scoped ? root : null;
  window.__kbVisited = new Map();
  window.__kbOrder = [];
  // Not inside a panel: what has focus there is what the panel did with it when it opened,
  // and taking it away closes the ones that close when focus leaves them. Where the walk
  // starts from is `dialogs.mjs`'s finding, not a thing to reset.
  if (!scoped && document.activeElement && document.activeElement !== document.body) {
    document.activeElement.blur();
  }
  // A `Tab` from outside the panel would walk the page behind it, so the walk is placed
  // inside when the panel left focus outside itself. That is a finding `dialogs.mjs`
  // already makes, and this walk is about what happens once inside.
  if (scoped && !root.contains(document.activeElement)) {
    const first = root.querySelector('[data-kb-known]');
    if (!first) return { gone: true, focusable: marks, positive };
    first.focus({ preventScroll: true });
  }
  // Whether there is a stop under focus *before* the first `Tab`. There is, whenever the
  // panel put focus on one of its controls, and pressing `Tab` before reading it left the
  // first option of every dropdown unmeasured: the walk read options two and three of a
  // list of three, and nothing at all of a list of one.
  const entered = scoped && root.contains(document.activeElement);
  return { focusable: marks, positive, entered };
}

/** Removes what this file wrote on the page, so a screenshot of it is the app's. */
function cleanRoute() {
  for (const el of document.querySelectorAll('[data-kb-known]'))
    el.removeAttribute('data-kb-known');
  document.getElementById('keyboard-sweep-still')?.remove();
  delete window.__kbVisited;
  delete window.__kbOrder;
  delete window.__kbScope;
}

/**
 * Reads the stop the last `Tab` landed on, and hands back everything about it.
 *
 * Everything is done here, in one round trip, on purpose: the element is measured, blurred,
 * measured again and re-focused within the same task, so nothing else about the page had a
 * chance to move between the two readings.
 */
function inspectFocus() {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) {
    return { done: true, where: el === document.body ? 'body' : 'nothing' };
  }

  // The mark this file wrote is not part of the app, and a report that quotes it sends a
  // reader looking for an attribute that only exists during a sweep.
  const quoted = (node) =>
    (node.outerHTML || '')
      .replace(/\s*data-kb-known="\d+"/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 160);

  const named = (node) => {
    const cls =
      typeof node.className === 'string' ? node.className : (node.className?.baseVal ?? '');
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
    const said = node.getAttribute?.('role') ? `[role=${node.getAttribute('role')}]` : '';
    return `${node.tagName.toLowerCase()}${keep ? '.' + keep : ''}${said}`;
  };

  const box = el.getBoundingClientRect();
  const onScreen =
    box.width > 0 &&
    box.height > 0 &&
    box.bottom > 0 &&
    box.right > 0 &&
    box.top < innerHeight &&
    box.left < innerWidth;

  // Who answers for the visible part of its box. An ancestor answering is a scroller with
  // the element clipped out of its visible part, which is not an overlay.
  let coveredBy = null;
  if (onScreen) {
    const left = Math.max(box.left, 0) + 1;
    const right = Math.min(box.right, innerWidth) - 1;
    const top = Math.max(box.top, 0) + 1;
    const bottom = Math.min(box.bottom, innerHeight) - 1;
    let mine = 0;
    let other = null;
    for (let i = 0; i <= 2; i += 1) {
      for (let j = 0; j <= 2; j += 1) {
        const x = left + ((right - left) * i) / 2;
        const y = top + ((bottom - top) * j) / 2;
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
        const at = document.elementFromPoint(x, y);
        if (!at) continue;
        if (at === el || el.contains(at) || at.contains(el)) mine += 1;
        else other = named(at);
      }
    }
    if (mine === 0 && other) coveredBy = other;
  }

  // What has to be photographed to answer "did anything change": the element, whatever
  // label activates it (a 1 px `sr-only` input is drawn by its label and nowhere else),
  // and a margin wide enough for a ring drawn outside the box. `outline-offset-2` on a
  // 2 px outline reaches 4 px out, and a `focus-within` border on a `py-1` wrapper about
  // as far; twelve is that with room, and small enough that a re-render elsewhere on the
  // page cannot walk into the frame.
  const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
  const own = el.closest('label');
  const frame = [box, label?.getBoundingClientRect(), own?.getBoundingClientRect()].filter(
    (r) => r && r.width > 0 && r.height > 0,
  );
  //
  // In page coordinates, not viewport ones. `Page.captureScreenshot` takes its clip from
  // the top-left of the *document*, and `getBoundingClientRect` answers from the top-left
  // of the *viewport*: handing one to the other photographs a region the walk has already
  // scrolled past, twice, identically, and reports every control below the first screenful
  // as having no focus indicator.
  const PAD = 12;
  const clip = {
    x: Math.max(0, Math.min(...frame.map((r) => r.left)) - PAD) + scrollX,
    y: Math.max(0, Math.min(...frame.map((r) => r.top)) - PAD) + scrollY,
  };
  clip.width =
    Math.min(innerWidth, Math.max(...frame.map((r) => r.right)) + PAD) + scrollX - clip.x;
  clip.height =
    Math.min(innerHeight, Math.max(...frame.map((r) => r.bottom)) + PAD) + scrollY - clip.y;

  // Kept so the caller can hand focus back after it has blurred the element to photograph
  // it without focus. `focus()` also restores the sequential navigation starting point, so
  // the next `Tab` continues the walk where it was.
  window.__kbCurrent = el;

  const known = el.getAttribute('data-kb-known');
  const visited = window.__kbVisited;
  const seenAt = visited.get(el) ?? null;
  const index = window.__kbOrder.length;
  if (seenAt === null) {
    visited.set(el, index);
    window.__kbOrder.push(el);
  }
  // Where this stop sits in the document, so the caller can say whether the walk went
  // backwards. `compareDocumentPosition` against the previous stop is the reading order
  // question asked exactly: FOLLOWING means the page reads this one later.
  const previous = index > 0 ? window.__kbOrder[index - 1] : null;
  const backwards =
    previous && previous !== el
      ? Boolean(
          previous.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING &&
          !(previous.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_CONTAINS),
        )
      : false;

  const scope = window.__kbScope ?? null;
  return {
    done: false,
    revisit: seenAt,
    known: known === null ? null : Number(known),
    // Only asked of a walk inside a panel. `inside` false ends that walk: the `Tab` went
    // back to the page the panel is covering, which is the overlay sweep's finding to make.
    inside: !scope || scope.contains(el),
    // The panel itself, which `useDialogFocus` focuses on open and gives a `tabindex="-1"`
    // for that: a container a screen reader reads, not a control anyone tabs to. Walked
    // over rather than photographed, or the eight dialogs that do the right thing would
    // come back as eight components with no focus ring.
    isScope: scope === el,
    signature: named(el),
    sample: quoted(el),
    words: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    typed: el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable,
    clip,
    onScreen,
    coveredBy,
    backwards,
    previous: previous && previous !== el ? named(previous) : null,
    box: { w: Math.round(box.width), h: Math.round(box.height) },
  };
}

/** Marked as focusable before the walk, still drawn after it, and never landed on. */
function neverReached() {
  const out = [];
  const visited = window.__kbVisited ?? new Map();
  for (const el of document.querySelectorAll('[data-kb-known]')) {
    if (visited.has(el)) continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;
    if (el.closest('[inert]')) continue;
    const cls = typeof el.className === 'string' ? el.className : (el.className?.baseVal ?? '');
    out.push({
      signature: `${el.tagName.toLowerCase()}${cls ? '.' + cls.split(/\s+/).slice(0, 2).join('.') : ''}`,
      sample: (el.outerHTML || '')
        .replace(/\s*data-kb-known="\d+"/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 160),
    });
  }
  return out;
}

/**
 * Controls a mouse can press and no `Tab` can reach.
 *
 * Everything else in this file reads what takes focus, and that is a blind spot by
 * construction: a control that takes no focus produces no stop, so it appears in no
 * section, and the cleanest report in the world says nothing about it. The import control
 * of `/reglages/donnees` sat there: a `<label>` around an `<input type="file">` in
 * Tailwind's `hidden`, which is `display: none`. Sixty tab presses never found it, this
 * sweep had nothing to find, and the accessible tree held the words « Importer un fichier »
 * as plain text with no control under them. Restoring a backup, which is what a reader
 * does on the day something went wrong, had no keyboard path at all.
 *
 * So this one question is asked of the DOM rather than of the walk, and it is asked of the
 * two shapes that carry it:
 *
 *  - **A `<label>` whose control no `Tab` reaches.** Clicking a label activates its
 *    control, so a label is an activation point whatever it wraps; when the control itself
 *    is out of the tab order, the pointer has a way in and the keyboard has none. This is
 *    the shape of the defect above, and `sr-only` rather than `hidden` is the whole fix:
 *    one takes the input out of the page, the other leaves it a pixel wide and reachable.
 *  - **A click handler on an element with neither a role nor a tabindex.** A `<div>` that
 *    answers a click and says nothing about itself is a button only a mouse knows about.
 *
 * Both are asked only of what is drawn, not inside an `[inert]` subtree and not disabled:
 * a control behind the read-only veil of the demo account is unreachable on purpose, and
 * so is a disabled button.
 *
 * ## Why neither a role nor a tabindex, rather than no tab stop
 *
 * Because a `tabindex="-1"` is a decision somebody wrote down, and this section is for the
 * ones nobody did. Without that line the question answers 148 elements over 62 routes, and
 * every one of them is a roving tabindex doing its job: the `role="tab"` of eight tab
 * lists, where only the selected tab is a stop and the arrows move between them, the `+`
 * and `-` of the number spinners, which duplicate the arrow keys of the field beside them,
 * and the reveal button of a password field. A radio group is the same pattern and is
 * handled where `prepareWalk` collapses it: a label wrapping a radio its group makes
 * reachable is not a finding here either.
 *
 * ## Why the handler is read from React and not from the element
 *
 * React attaches one listener per event type on the root container and dispatches from
 * there, so the element itself carries no `onclick` and `DOMDebugger.getEventListeners`
 * answers for the root. The handler lives on the host node under `__reactProps$<random>`,
 * which is written in production builds as well as development ones. A handler attached by
 * hand with `addEventListener` is therefore invisible to this reading; this app has none,
 * and a count of the nodes carrying React props is printed with the section so that a
 * reading of zero cannot pass for a page with nothing wrong.
 */
function mouseOnly() {
  const NATIVE =
    'a[href], area[href], button, input, select, textarea, summary, audio[controls], video[controls], [contenteditable=""], [contenteditable="true"]';

  // The marks `prepareWalk` has just written, which are the browser's own answer to what a
  // `Tab` can land on. Re-deriving that list here would be a second, slightly different
  // answer to a question already asked once in this file.
  const reaches = (el) => {
    if (!el) return false;
    if (el.hasAttribute('data-kb-known')) return true;
    // The one radio of a group that is a tab stop stands for all of them: the others are
    // reached with the arrow keys, and `prepareWalk` leaves them unmarked for that reason.
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name) {
      const same = `input[type="radio"][name="${CSS.escape(el.name)}"][data-kb-known]`;
      return Boolean(document.querySelector(same));
    }
    return false;
  };

  const out = [];
  let withProps = 0;
  for (const el of document.querySelectorAll('*')) {
    const propsKey = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
    if (propsKey) withProps += 1;

    if (el.closest('[inert]')) continue;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;

    let why = null;
    if (el instanceof HTMLLabelElement && el.control) {
      why = 'a label, and a click on it activates its control';
    } else if (
      propsKey &&
      typeof el[propsKey].onClick === 'function' &&
      !el.matches(NATIVE) &&
      !el.hasAttribute('role') &&
      !el.hasAttribute('tabindex') &&
      // What tells a mouse that something can be pressed, and the line that separates this
      // app's markup from its charts: every recharts wrapper carries an onClick of the
      // library's own and draws `cursor: default`, which is ten findings a run and none of
      // them Badlen's. The cost is named rather than hidden: a handler on an element that
      // draws an arrow is missed here, and it is a control the mouse does not have either.
      getComputedStyle(el).cursor === 'pointer'
    ) {
      why = 'a click handler, with neither a role nor a tabindex';
    }
    if (!why) continue;

    // Reachable through itself, through what it wraps, or through what wraps it: a span
    // with an onClick inside a button is the button's business, and a card that answers a
    // click but holds a link has a keyboard path through the link.
    if (el.hasAttribute('data-kb-known')) continue;
    if (el.closest('[data-kb-known]')) continue;
    if (el.querySelector('[data-kb-known]')) continue;
    if (el instanceof HTMLLabelElement && reaches(el.control)) continue;

    const cls = typeof el.className === 'string' ? el.className : (el.className?.baseVal ?? '');
    out.push({
      why,
      signature: `${el.tagName.toLowerCase()}${cls ? '.' + cls.split(/\s+/).slice(0, 2).join('.') : ''}`,
      text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      box: { w: Math.round(box.width), h: Math.round(box.height) },
      sample: (el.outerHTML || '')
        .replace(/\s*data-kb-known="\d+"/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 160),
    });
  }
  return { rows: out, withProps };
}

/* -------------------------------------------------------------- the measure, */

/**
 * Two photographs of the same region, one with the stop focused and one without, and
 * whether they are the same image.
 *
 * A photograph rather than a computed style, and the difference is not academic. A hash of
 * the whole computed style of the element, its ancestors, its descendants and their
 * pseudo-elements reports nothing at all on any route: Tailwind v4 writes `outline-none` as
 * `--tw-outline-style: none` over a registered property whose initial value is `solid`, so
 * taking focus changes a custom property, paints nothing, and every hash of every style says
 * something changed. A style that changes is not a pixel that changes, and only one of the
 * two is the criterion.
 *
 * The two images are compared as the browser encodes them. Identical pixels give
 * identical PNG bytes from the same encoder in the same process, and anything else counts
 * as a difference, which errs towards calling a stop visible: this reports fewer defects
 * than exist, never more.
 */
async function photographFocus(client, page, clip) {
  const shoot = () =>
    client
      .send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: 1 },
        captureBeyondViewport: false,
      })
      .then((r) => r.data);
  const focused = await shoot();
  const how = await page.evaluate(unfocus);
  const blurred = await shoot();
  await page.evaluate(refocus);
  return { same: focused === blurred, how };
}

/**
 * Takes the focus off the photographed stop for the second shot, without taking it out of
 * the panel the stop lives in.
 *
 * Outside a panel, and inside one whose other stops are all in frame, this is a `blur()`:
 * focus goes to `<body>`, which is exactly the state being compared against.
 *
 * Inside a panel it usually cannot be. The home-made dropdown closes when focus leaves it,
 * and that is not a bug to work around: it is the reason a list does not float over a page
 * a visitor has tabbed back into. A `blur()` between the two shots photographs the page
 * the list was floating over and calls every option's ring visible. So focus is moved
 * somewhere else *inside the same panel*, in this order:
 *
 *  1. Another control of the panel, far enough from the frame being photographed that its
 *     own ring cannot walk into the picture. Twice the frame's padding, because a ring is
 *     drawn outside its control: `outline-offset-2` on a 2 px outline reaches 4 px out, and
 *     a neighbour 8 px away would otherwise light up in the photograph and call the stop
 *     visible. The three stacked options of a dropdown are exactly that neighbour.
 *  2. The panel itself, lent a `tabindex="-1"` for the length of one photograph when it has
 *     none. Focus stays inside the dropdown's own subtree, so it stays open, and a
 *     container does not draw a ring of its own inside the frame.
 *  3. A plain `blur()`, when the panel refused focus. The caller then checks whether the
 *     panel survived it and stops walking rather than trusting the picture.
 *
 * `preventScroll` throughout: `Page.captureScreenshot` takes its clip in document
 * coordinates, so a scroll between the two shots moves everything in the frame and every
 * stop of the panel would read as having a focus indicator.
 */
function unfocus() {
  const el = document.activeElement;
  const scope = window.__kbScope;
  if (scope && el) {
    const box = el.getBoundingClientRect();
    const PAD = 24;
    const clear = (r) =>
      r.width > 0 &&
      r.height > 0 &&
      (r.right < box.left - PAD ||
        r.left > box.right + PAD ||
        r.bottom < box.top - PAD ||
        r.top > box.bottom + PAD);
    const other = [...scope.querySelectorAll('[data-kb-known]')].find(
      (node) =>
        node !== el &&
        !node.contains(el) &&
        !el.contains(node) &&
        clear(node.getBoundingClientRect()),
    );
    if (other) {
      other.focus({ preventScroll: true });
      if (document.activeElement === other) return 'moved';
    }
    if (scope !== el && !scope.hasAttribute('tabindex')) {
      scope.setAttribute('tabindex', '-1');
      scope.setAttribute('data-kb-lent', '');
    }
    if (scope !== el) {
      scope.focus({ preventScroll: true });
      if (document.activeElement === scope) return 'panel';
    }
  }
  el?.blur();
  return 'blurred';
}

/** Hands the stop its focus back, and the panel back what it was lent. */
function refocus() {
  window.__kbCurrent?.focus({ preventScroll: true });
  for (const el of document.querySelectorAll('[data-kb-lent]')) {
    el.removeAttribute('tabindex');
    el.removeAttribute('data-kb-lent');
  }
}

async function measureRoute(page, client, route) {
  await openRoute(page, BASE, route, {
    refusing: 'walking the login form under every route name',
  });
  const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
  if (!ready) return { route, unmeasured: why };
  await page.waitForLoadState('networkidle').catch(() => {});
  await waitForStillness(page);

  const { focusable, positive } = await page.evaluate(prepareWalk, false);
  // Asked of the page at rest, before a single `Tab`: what follows measures stops, and the
  // whole point of this question is the controls that are not stops at all.
  const { rows: mouse, withProps } = await page.evaluate(mouseOnly);

  const stops = [];
  const shot = new Map();
  let unphotographed = 0;
  let trap = null;
  let truncated = false;
  for (let i = 0; i < MAX_STOPS; i += 1) {
    await page.keyboard.press('Tab');
    const step = await page.evaluate(inspectFocus);
    if (step.done) break;

    if (step.revisit !== null) {
      // Back on a stop already walked. Coming back to the first one is the document
      // cycling, which is how a page with no browser chrome ends; coming back to any
      // other one is focus that cannot get past something.
      trap =
        step.revisit === 0
          ? null
          : {
              at: step.signature,
              sample: step.sample,
              from: stops.length ? stops[stops.length - 1].signature : null,
              cycle: stops.length - step.revisit,
              stuck: stops.length > 0 && stops[stops.length - 1].signature === step.signature,
            };
      break;
    }

    // Whether the focus is visible is a fact about a component, not about each of the two
    // hundred rows that draw it, so each signature is photographed a few times per route
    // and no more. Without this cap the operations table alone is 832 pairs of
    // photographs of the same four controls.
    const seen = shot.get(step.signature) ?? 0;
    if (!step.onScreen || step.clip.width <= 0 || step.clip.height <= 0) unphotographed += 1;
    else if (seen < PHOTOS_PER_SIGNATURE) {
      shot.set(step.signature, seen + 1);
      step.invisibleFocus = (await photographFocus(client, page, step.clip)).same;
    }

    stops.push(step);
    if (i === MAX_STOPS - 1) truncated = true;
  }

  // For the reason the panel walk gives: what a walk was stopped before reaching is the
  // ceiling talking, and the route is already printed under `WALKS CUT SHORT`.
  const missed = truncated ? [] : await page.evaluate(neverReached);
  await page.evaluate(cleanRoute);

  return {
    route,
    focusable,
    positive,
    stops: stops.length,
    photographed: [...shot.values()].reduce((n, v) => n + v, 0),
    signatures: shot.size,
    unphotographed,
    truncated,
    trap,
    missed,
    mouse,
    withProps,
    invisible: stops.filter((s) => s.invisibleFocus),
    offScreen: stops.filter((s) => !s.onScreen),
    covered: stops.filter((s) => s.coveredBy),
    backwards: stops.filter((s) => s.backwards),
  };
}

/* -------------------------------------------- the measure, inside what opens, */

/**
 * Walks the panel that is open with `Tab`, and hands back its stops.
 *
 * The walk ends the moment a `Tab` leaves the panel or comes back to a stop it has already
 * seen. Neither is a finding here: a modal that cycles is a modal doing its job, and a
 * dropdown that lets a `Tab` out and closes behind it is the shape it is meant to have.
 * What is asked of each stop on the way is what is asked of a stop on a page.
 */
async function walkPanel(page, client) {
  const prepared = await page.evaluate(prepareWalk, true);
  if (prepared.gone) return null;

  const stops = [];
  const shot = new Map();
  let unphotographed = 0;
  let cut = false;
  let closedByMeasure = false;
  for (let i = 0; i < MAX_PANEL_STOPS; i += 1) {
    // The control the walk was placed on is a stop like any other, and pressing `Tab`
    // before reading it would leave the first control of every such panel unmeasured.
    if (i > 0 || !prepared.entered) await page.keyboard.press('Tab');
    const step = await page.evaluate(inspectFocus);
    if (step.done || !step.inside || step.revisit !== null) break;
    if (step.isScope) continue;

    const seen = shot.get(step.signature) ?? 0;
    if (!step.onScreen || step.clip.width <= 0 || step.clip.height <= 0) unphotographed += 1;
    else if (seen < PHOTOS_PER_SIGNATURE) {
      shot.set(step.signature, seen + 1);
      const photo = await photographFocus(client, page, step.clip);
      step.invisibleFocus = photo.same;
      // A panel that could not spare a control out of frame was photographed with a
      // `blur()`, and a panel that closes on `blur` is now gone: the shot compared two
      // different pages and says nothing. The walk stops here rather than reporting it.
      if (photo.how === 'blurred') {
        const alive = await page.evaluate(() =>
          Boolean(window.__kbScope?.isConnected && window.__kbScope.checkVisibility()),
        );
        if (!alive) {
          closedByMeasure = true;
          delete step.invisibleFocus;
          break;
        }
      }
    }

    stops.push(step);
    if (i === MAX_PANEL_STOPS - 1) cut = true;
  }

  // A walk that was cut short did not fail to reach anything: it was stopped. Asking a
  // half-walked panel what a `Tab` never landed on turns the ceiling into 93 findings, all
  // of them options of the two category lists the ceiling had cut in half.
  const missed = cut ? [] : await page.evaluate(neverReached);
  await page.evaluate(cleanRoute);

  return {
    focusable: prepared.focusable,
    positive: prepared.positive,
    stops,
    photographed: [...shot.values()].reduce((n, v) => n + v, 0),
    signatures: shot.size,
    unphotographed,
    cut,
    closedByMeasure,
    missed,
  };
}

/**
 * Presses the controls of one route and walks what appears.
 *
 * `tried` and `seen` are carried across routes: a control that has opened nothing on two
 * routes is dropped, and a panel already walked is opened, counted as a repeat and closed.
 * The panel a finding was measured in is part of its grouping key, because the same close
 * cross drawn in two dialogs is two components to fix.
 */
async function measureRouteOverlays(page, client, route, tried, seen) {
  const result = {
    route,
    focusable: 0,
    positive: [],
    stops: 0,
    photographed: 0,
    signatures: 0,
    unphotographed: 0,
    clicks: 0,
    repeats: 0,
    panels: [],
    cut: [],
    closedByMeasure: [],
    missed: [],
    invisible: [],
    offScreen: [],
    covered: [],
    backwards: [],
  };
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
    const walked = await walkPanel(page, client);
    if (!walked) continue;
    const where = overlay.name || overlay.signature;
    result.focusable += walked.focusable;
    result.stops += walked.stops.length;
    result.photographed += walked.photographed;
    result.signatures += walked.signatures;
    result.unphotographed += walked.unphotographed;
    const tag = (x) => ({ ...x, overlay: where });
    for (const x of walked.positive) result.positive.push(tag(x));
    for (const x of walked.missed) result.missed.push(tag(x));
    for (const x of walked.stops) {
      if (x.invisibleFocus) result.invisible.push(tag(x));
      if (!x.onScreen) result.offScreen.push(tag(x));
      if (x.coveredBy) result.covered.push(tag(x));
      if (x.backwards) result.backwards.push(tag(x));
    }
    if (walked.cut) result.cut.push(where);
    if (walked.closedByMeasure) result.closedByMeasure.push(where);
    result.panels.push({
      signature: overlay.signature,
      name: overlay.name,
      role: overlay.role,
      trigger: candidate.words,
      stops: walked.stops.length,
      invisible: walked.stops.filter((s) => s.invisibleFocus).length,
    });
  }
  if (tally.unmeasured) return { route, unmeasured: tally.unmeasured };
  result.clicks = tally.clicks;
  result.repeats = tally.repeats;

  return result;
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
  const context = await browser.newContext({
    storageState: session,
    viewport: { width: WIDTH, height: HEIGHT },
    locale: 'fr-FR',
  });
  const page = await context.newPage();
  // The screenshots go through the protocol rather than through `page.screenshot`, which
  // waits for fonts and animations on every call: this takes two of them per photographed
  // stop and the walk is thousands of stops long.
  const client = await context.newCDPSession(page);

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

  // Carried across routes in overlay mode: a panel is walked once, wherever it opens from,
  // and a control that has opened nothing twice is not pressed a third time.
  const tried = new Map();
  const seen = new Set();

  for (const [index, route] of routes.entries()) {
    const label = route || 'dashboard';
    process.stdout.write(`[${index + 1}/${routes.length}] /${label} `);
    const result = OVERLAYS
      ? await measureRouteOverlays(page, client, route, tried, seen)
      : await measureRoute(page, client, route);
    results.push(result);
    if (result.unmeasured) console.log(`: NOT MEASURED, ${result.unmeasured}`);
    else {
      console.log(
        `: ${OVERLAYS ? `${result.clicks} control(s) pressed, ${result.panels.length} panel(s) walked${result.repeats ? `, ${result.repeats} already walked elsewhere` : ''}, ` : ''}` +
          `${result.stops} stop(s)` +
          `${result.truncated ? ` (TRUNCATED at ${MAX_STOPS})` : ''}, ` +
          `${result.invisible.length} invisible, ${result.offScreen.length} off screen, ` +
          `${result.covered.length} behind something, ${result.backwards.length} backwards, ` +
          `${result.missed.length} never reached` +
          `${result.mouse?.length ? `, ${result.mouse.length} MOUSE ONLY` : ''}` +
          `${result.trap ? ', TRAPPED' : ''} ` +
          `[${result.photographed} photograph(s) of ${result.signatures} component(s)]`,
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
console.log(
  `KEYBOARD SWEEP of ${BASE} at ${WIDTH}x${HEIGHT}, Tab only` +
    `${OVERLAYS ? ', inside what a click opens' : ''}`,
);
console.log('='.repeat(78));

// Said here and not only at the end, because a partial report reads exactly like a
// complete one: the routes the run never reached leave no line anywhere below.
if (stopped) {
  console.log(
    `\nINCOMPLETE. The run stopped after ${results.length} route(s): ${stopped.message}\n` +
      `Everything below is what it had walked by then, and says nothing about the rest.`,
  );
}

const unmeasured = results.filter((r) => r.unmeasured);
if (unmeasured.length) {
  console.log('\nPAGES NEVER WALKED, and their silence below means nothing\n');
  for (const r of unmeasured) console.log(`  /${r.route || 'dashboard'}: ${r.unmeasured}`);
}

const measured = results.filter((r) => !r.unmeasured);
const truncated = measured.filter((r) => r.truncated);
if (truncated.length) {
  console.log(`\nWALKS CUT SHORT at ${MAX_STOPS} stops, so the rest of these pages is unwalked\n`);
  for (const r of truncated) console.log(`  /${r.route || 'dashboard'}`);
}
const cutPanels = measured.flatMap((r) => r.cut ?? []);
if (cutPanels.length) {
  console.log(`\nPANELS CUT SHORT at ${MAX_PANEL_STOPS} stops, so the rest of them is unwalked\n`);
  for (const name of new Set(cutPanels)) console.log(`  ${name}`);
}
// Not a finding about the app: a panel that closes when focus leaves it is doing its job,
// and this run had no control out of frame to hand its focus to instead.
// Printed because a panel walked halfway leaves the same clean lines below as one walked
// to the end.
const closedByMeasure = measured.flatMap((r) => r.closedByMeasure ?? []);
if (closedByMeasure.length) {
  console.log('\nPANELS THE MEASUREMENT ITSELF CLOSED, walked no further than that stop\n');
  for (const name of new Set(closedByMeasure)) console.log(`  ${name}`);
}

/** One control on nine routes is one defect, not nine. */
function group(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!groups.has(id)) groups.set(id, { ...row, n: 0, routes: new Set() });
    const g = groups.get(id);
    g.n += 1;
    g.routes.add(row.route);
  }
  return [...groups.values()].sort((a, b) => b.n - a.n);
}

const withRoute = (r, list) => (list ?? []).map((x) => ({ ...x, route: r.route || 'dashboard' }));
const where = (g) =>
  `      ${g.overlay ? `in « ${g.overlay} », ` : ''}${g.routes.size} route(s): ` +
  `${[...g.routes].slice(0, 5).join(', ')}${g.routes.size > 5 ? ', …' : ''}`;
/**
 * The same close cross drawn in two dialogs is two components to fix, so the panel a stop
 * was walked in is part of what makes it one finding rather than another.
 */
const perPanel = (x) => `${x.signature}${x.overlay ? `|${x.overlay}` : ''}`;

const invisible = group(
  measured.flatMap((r) => withRoute(r, r.invisible)),
  perPanel,
);
console.log(
  `\nSTOPS WHERE TAKING FOCUS CHANGES NOTHING ON SCREEN: ${invisible.length} component(s), ` +
    `${invisible.reduce((n, g) => n + g.n, 0)} stop(s)\n`,
);
for (const g of invisible) {
  console.log(`  ${g.signature} — ${g.box.w} x ${g.box.h} px, ${g.n} stop(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!invisible.length) console.log('  every stop walked draws something when it takes focus.');

const offScreen = group(
  measured.flatMap((r) => withRoute(r, r.offScreen)),
  perPanel,
);
console.log(
  `\nSTOPS DRAWN NOWHERE A VISITOR CAN SEE: ${offScreen.length} component(s), ` +
    `${offScreen.reduce((n, g) => n + g.n, 0)} stop(s)\n`,
);
for (const g of offScreen) {
  console.log(`  ${g.signature} — box ${g.box.w} x ${g.box.h} px, ${g.n} stop(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!offScreen.length) console.log('  every stop walked is on screen when it takes focus.');

const covered = group(
  measured.flatMap((r) => withRoute(r, r.covered)),
  (x) => `${perPanel(x)}|${x.coveredBy}`,
);
console.log(
  `\nSTOPS BEHIND SOMETHING ELSE: ${covered.length} component(s), ` +
    `${covered.reduce((n, g) => n + g.n, 0)} stop(s)\n`,
);
for (const g of covered) {
  console.log(
    `  ${g.signature} — every point of its box answers with ${g.coveredBy}, ${g.n} stop(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!covered.length) console.log('  every stop walked answers for its own box.');

// A walk inside a panel ends by cycling back into it, which is what `aria-modal` promises,
// so the trap question belongs to the run over the pages. `dialogs.mjs` asks it of what
// opens, and it is the one section this mode does not repeat.
const traps = OVERLAYS ? [] : measured.filter((r) => r.trap);
if (!OVERLAYS) console.log(`\nKEYBOARD TRAPS AND DEAD ENDS: ${traps.length} route(s)\n`);
for (const r of traps) {
  const t = r.trap;
  console.log(
    `  /${r.route || 'dashboard'}: ${t.stuck ? 'Tab leaves focus where it was' : `focus returns to a stop already walked after ${t.cycle} stop(s)`}`,
  );
  console.log(`      at ${t.at}${t.from ? `, coming from ${t.from}` : ''}`);
  console.log(`      « ${t.sample} »`);
}
if (!OVERLAYS && !traps.length) console.log('  every walk reached the end of its document.');

const backwards = group(
  measured.flatMap((r) => withRoute(r, r.backwards)),
  (x) => `${x.previous}|${perPanel(x)}`,
);
const positive = group(
  measured.flatMap((r) => withRoute(r, r.positive)),
  (x) => x.sample,
);
console.log(
  `\nSTOPS THE WALK REACHES BEFORE WHAT THE PAGE READS FIRST: ${backwards.length} pair(s), ` +
    `${backwards.reduce((n, g) => n + g.n, 0)} stop(s); ` +
    `${positive.reduce((n, g) => n + g.n, 0)} element(s) with a positive tabindex\n`,
);
for (const g of backwards) {
  console.log(`  ${g.previous} → ${g.signature}, which the document reads earlier, ${g.n} stop(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
for (const g of positive) {
  console.log(`  tabindex=${g.tabindex}, ${g.n} element(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!backwards.length && !positive.length) {
  console.log('  every walk follows the order of its document.');
}

const missed = group(
  measured.flatMap((r) => withRoute(r, r.missed)),
  perPanel,
);
console.log(
  `\nFOCUSABLE IN THE ${OVERLAYS ? 'PANEL' : 'DOM'}, NEVER REACHED BY A TAB: ${missed.length} component(s), ` +
    `${missed.reduce((n, g) => n + g.n, 0)} element(s)\n`,
);
for (const g of missed) {
  console.log(`  ${g.signature}, ${g.n} element(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!missed.length) console.log('  every element the DOM offers to a tab was landed on.');

// The other half of that question, and the one the walk above cannot ask: `missed` is an
// element a `Tab` could have landed on and did not, this is one it could never land on at
// all. A sweep that reads what takes focus is silent about a control that takes none, so
// this section is read from the DOM instead of from the walk.
if (!OVERLAYS) {
  const mouse = group(
    measured.flatMap((r) => withRoute(r, r.mouse)),
    (x) => x.sample,
  );
  const props = measured.reduce((n, r) => Math.max(n, r.withProps ?? 0), 0);
  console.log(
    `\nCONTROLS A MOUSE CAN PRESS AND A TAB CANNOT REACH: ${mouse.length} component(s), ` +
      `${mouse.reduce((n, g) => n + g.n, 0)} element(s)\n`,
  );
  for (const g of mouse) {
    console.log(`  ${g.signature}: ${g.why}, ${g.box.w} x ${g.box.h} px, ${g.n} element(s)`);
    console.log(where(g));
    if (g.text) console.log(`      reads « ${g.text} »`);
    console.log(`      « ${g.sample} »`);
  }
  if (!mouse.length) {
    console.log(
      '  every label activates a control a tab reaches, and every click handler sits on ' +
        'something that is a tab stop, wraps one or is wrapped by one.',
    );
  }
  // A reading of zero means nothing if the handlers were never found: React keeps them on
  // the host node under a key whose suffix it makes up at runtime, and a build that stopped
  // doing so would leave this section permanently, silently clean.
  console.log(
    `  (read from ${props} element(s) carrying React props on the busiest route; a count ` +
      `of 0 there would mean this question was never asked.)`,
  );
}

if (OVERLAYS) {
  const panels = measured.flatMap((r) =>
    (r.panels ?? []).map((p) => ({ ...p, route: r.route || 'dashboard' })),
  );
  console.log(`\nWHAT WAS OPENED: ${panels.length} distinct panel(s)\n`);
  for (const p of panels) {
    console.log(
      `  ${p.name || '(no name)'} — ${p.role ?? 'no role'}, ${p.stops} stop(s), ` +
        `${p.invisible} without a visible focus, from « ${p.trigger} » on /${p.route}`,
    );
  }
  if (!panels.length) console.log('  nothing opened: every line above is about nothing.');
}

const sum = (key) => measured.reduce((n, r) => n + (r[key] ?? 0), 0);
console.log(
  `\n${measured.length} route(s) walked, ${sum('stops')} tab stop(s) pressed, ` +
    `${sum('focusable')} element(s) the DOM offered. Focus visibility is photographed ` +
    `${PHOTOS_PER_SIGNATURE} time(s) per component per ${OVERLAYS ? 'panel' : 'route'}: ` +
    `${sum('photographed')} pair(s) of screenshots, and ${sum('unphotographed')} stop(s) never ` +
    `photographed for want of being on screen. ` +
    (OVERLAYS
      ? `Every line above is about a panel somebody opened, and nothing about the pages ` +
        `underneath: the same run without OVERLAYS=1 measures those.`
      : `A dialog that is not open and a menu that is closed are in no line above: this ` +
        `walk never activates anything.`),
);

if (writing) {
  const file = join(OUT_DIR, OVERLAYS ? 'keyboard-overlays.json' : 'keyboard.json');
  await writeFile(
    file,
    JSON.stringify(
      { base: BASE, width: WIDTH, height: HEIGHT, overlays: OVERLAYS, results },
      null,
      2,
    ),
  );
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
