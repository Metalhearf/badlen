/**
 * Opening what sits on top of a page: dialogs, drawers and menus, found by pressing.
 *
 * Both halves live here. `installOverlayProbe` is everything that runs inside the page and
 * has to be autonomous; `eachOverlay` at the bottom is the walk that drives it.
 *
 * Two sweeps need this. `dialogs.mjs` asks what the keyboard can do once an overlay is
 * open; `contrast.mjs`, with `OVERLAYS=1`, asks what its colours read at on the
 * twenty-four palettes. Both have to press the same controls in the same way to get
 * there, and a second copy of that walk would drift from this one. So the walk is written
 * here, once.
 *
 * What is here is only the opening: marking the controls worth pressing, pressing one,
 * and saying what appeared. What to ask of what appeared belongs to the caller.
 */

import { nextPainted, openRoute, waitForContent, waitForStillness } from './badlen-page.mjs';

/**
 * How often an opening panel is asked whether it has finished filling.
 *
 * The one interval in this file, and it is the sampling rate of a condition rather than a
 * wait: `waitForContent` samples a loading route at the same rate, because content arrives
 * over hundreds of milliseconds and a shorter window calls a half-drawn thing still.
 */
const SETTLE_SAMPLE = 250;

/** Signing out would make every route after it the login form under another name. */
const OVERLAY_DENY = 'd[ée]connex|logout|sign out';

/**
 * Everything this sweep does inside the page, installed once per page load on `window`.
 *
 * One bootstrap rather than a function per `page.evaluate` call: an evaluated function is
 * serialised alone, without anything it closes over, so helpers shared by four of them
 * have to live in the page. It also gives the walk somewhere to keep the two references
 * it needs between round trips: the control that was pressed and the overlay that
 * appeared.
 */
function installOverlayProbe() {
  if (!document.getElementById('dialog-sweep-still')) {
    const style = document.createElement('style');
    style.id = 'dialog-sweep-still';
    // For the reason the other sweeps kill them: an overlay is looked at a few hundred
    // milliseconds after opening, and a fading backdrop is a box of the right size with
    // nothing in it yet.
    style.textContent =
      '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.appendChild(style);
  }

  const OVERLAY =
    'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';
  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex^="-"])';

  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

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

  const words = (node) =>
    (node.getAttribute?.('aria-label') || node.innerText || node.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();

  /**
   * Closed, for an overlay.
   *
   * Not "removed from the document": a panel closed by an attribute or a class is still
   * connected, and asking `isConnected` says every one of them is still open. The probe page
   * closes its dialogs that way, so the question has to be "is it still drawn": on
   * `isConnected` alone its good dialog reads as a keyboard trap.
   */
  const gone = (overlay) => !overlay || !overlay.isConnected || !overlay.checkVisibility();

  /** An element as the app ships it, without what this file wrote on it. */
  const quote = (node) =>
    (node.outerHTML || '')
      .replace(/\s*data-dlg-cand="[^"]*"/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 160);

  const api = {
    named,
    trigger: null,
    triggerName: null,
    overlay: null,
    before: null,

    /**
     * Marks every control worth pressing and hands back what they are.
     *
     * One instance of a component per route. The operations table is two hundred rows of
     * the same four buttons and whether row 137's bin opens a dialog is a fact about the
     * bin, not about row 137. The first two words of the name are part of the signature so
     * that "Modifier" and "Supprimer" stay two controls while the two hundred rows they
     * name collapse into one each.
     */
    prepare(deny, limit) {
      const denyRe = new RegExp(deny, 'i');
      for (const el of document.querySelectorAll('[data-dlg-cand]'))
        el.removeAttribute('data-dlg-cand');
      const SELECTOR = 'button, [role="button"], summary, [aria-haspopup], [aria-expanded]';
      const out = [];
      const seen = new Set();
      let truncated = false;
      for (const el of document.querySelectorAll(SELECTOR)) {
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
        // No visitor can press into an `inert` region; `click()` from here would.
        if (el.closest('[inert]')) continue;
        if (el.tagName === 'A') continue;
        if (!shown(el)) continue;
        const said = words(el);
        if (denyRe.test(said)) continue;
        const signature = `${named(el)}|${said.split(' ').slice(0, 2).join(' ').toLowerCase()}`;
        if (seen.has(signature)) continue;
        seen.add(signature);
        if (out.length >= limit) {
          truncated = true;
          break;
        }
        // The mark is the signature and not the position in this list. A click that
        // collapses the sidebar takes three controls out of the next list, every mark
        // after it shifts by three, and the sweep then presses controls under the names
        // of their neighbours: five of eight on /objectifs, the first time this ran.
        el.setAttribute('data-dlg-cand', signature);
        out.push({ signature, words: said.slice(0, 60), sample: quote(el) });
      }
      return { candidates: out, truncated };
    },

    /**
     * Presses one control, after remembering everything that was already in the document.
     *
     * The set of elements is taken rather than a set of marks: marking every positioned
     * element means a `getComputedStyle` on ten thousand nodes before every one of the
     * eighty clicks of a route, and the question here is only "is this node new".
     */
    press(signature) {
      const el = [...document.querySelectorAll('[data-dlg-cand]')].find(
        (node) => node.getAttribute('data-dlg-cand') === signature,
      );
      if (!el) return { gone: true };
      api.expandedBefore = el.getAttribute('aria-expanded');
      api.labelBefore = el.getAttribute('aria-label');
      // What is *drawn* before the click, not what is in the document before it. React
      // mounts this app's dialogs when they open, so the two lists are the same here, but
      // a panel written in the page and merely un-hidden on click is in the document all
      // along, and a sweep comparing node lists finds nothing and prints a clean report.
      // The probe page is written that way on purpose and caught exactly this.
      // `checkVisibility` over five thousand nodes costs five milliseconds, measured.
      api.before = new Set(
        [...document.body.querySelectorAll('*')].filter((node) => node.checkVisibility()),
      );
      api.trigger = el;
      api.triggerName = `${named(el)}|${words(el).slice(0, 40)}`;
      api.overlay = null;
      // Focused first, and this is not a detail. `el.click()` alone moves focus nowhere,
      // so the sequential navigation start point stays at the top of the document and the
      // first `Tab` after opening lands on the first control of the page rather than on
      // the one after the trigger. Both are outside the dialog, so the finding would be
      // the same and the sentence explaining it would be false. Focusing then clicking is
      // also exactly what a visitor without a mouse does: tab to it, press Enter.
      el.focus?.();
      // `click()` belongs to HTMLElement. An `<svg>` or a `<g>` carrying `role="button"`
      // or `aria-expanded` is a control this sweep has to press and has no such method,
      // so calling it throws and ends the run.
      if (typeof el.click === 'function') el.click();
      else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      return { gone: false };
    },

    /** What appeared on top of the page, if anything. */
    detect() {
      const declared = [...document.querySelectorAll(OVERLAY)].filter(
        (el) => !api.before.has(el) && shown(el),
      );
      const undeclared = [];
      if (!declared.length) {
        for (const el of document.body.querySelectorAll('*')) {
          if (api.before.has(el)) continue;
          const style = getComputedStyle(el);
          if (style.position !== 'fixed' && style.position !== 'absolute') continue;
          if (style.visibility === 'hidden' || style.display === 'none') continue;
          const box = el.getBoundingClientRect();
          if (box.width * box.height < innerWidth * innerHeight * 0.25) continue;
          if (!el.querySelector(FOCUSABLE)) continue;
          undeclared.push(el);
        }
      }
      // A backdrop and the panel inside it both match. The panel is the one carrying the
      // role and the one a visitor is looking at, so the innermost wins.
      const pick = declared.length
        ? declared.reduce((a, b) => (a.contains(b) ? b : a))
        : undeclared.length
          ? undeclared.reduce((a, b) => (a.contains(b) ? b : a))
          : null;
      if (!pick) return null;

      api.overlay = pick;
      const labelledby = pick.getAttribute('aria-labelledby');
      const heading = pick.querySelector('h1, h2, h3');
      const name = (
        pick.getAttribute('aria-label') ||
        (labelledby ? (document.getElementById(labelledby)?.textContent ?? '') : '') ||
        (heading?.textContent ?? '')
      )
        .replace(/\s+/g, ' ')
        .trim();
      const active = document.activeElement;
      const focusables = [...pick.querySelectorAll(FOCUSABLE)].filter(shown);

      return {
        declared: declared.length > 0,
        role: pick.getAttribute('role') ?? (pick.localName === 'dialog' ? 'dialog' : null),
        modal: pick.getAttribute('aria-modal') === 'true' || pick.matches(':modal'),
        name: name.slice(0, 60),
        signature: `${named(pick)}|${name.slice(0, 40)}`,
        sample: quote(pick),
        focusables: focusables.length,
        // Where focus is the moment the overlay exists.
        focusOnOpen:
          !active || active === document.body || active === document.documentElement
            ? 'body'
            : pick.contains(active)
              ? 'inside'
              : active === api.trigger
                ? 'trigger'
                : 'elsewhere outside',
        // Whether the page behind is hidden from the keyboard the way `aria-modal` claims
        // it is hidden from a screen reader. Asked of every sibling of every ancestor and
        // not of the children of `<body>`: a dialog rendered inside the application root
        // has exactly one thing beside it at that level, itself, and asking there answers
        // "nothing else to hide" for every dialog ever written.
        inertBehind: (() => {
          if (pick.matches(':modal')) return true;
          for (let node = pick; node && node !== document.body; node = node.parentElement) {
            for (const sibling of node.parentElement?.children ?? []) {
              if (sibling === node) continue;
              if (sibling.hasAttribute('inert')) continue;
              if (sibling.getAttribute('aria-hidden') === 'true') continue;
              if (!sibling.querySelector(FOCUSABLE) && !sibling.matches(FOCUSABLE)) continue;
              return false;
            }
          }
          return true;
        })(),
      };
    },

    /**
     * Whether every control of the open overlay can be put in front of the reader.
     *
     * The other four questions are a keyboard visitor's. This one is the mouse's, and
     * nothing asked it until a dialog 784px tall was found holding its Save button at
     * 775px with no way to scroll: on a 1366x768 laptop the one gesture the whole app
     * rests on could not be finished, and a sweep running in a 900px window had reported
     * that dialog clean four times over.
     *
     * A control outside the window is not the finding. A control outside the window that
     * nothing can bring in is. So each one that starts out of view is asked to scroll
     * itself in and measured again: what answers no is reachable by nothing, because
     * `scrollIntoView` drives every scrollable ancestor there is, which is exactly what a
     * wheel, a scrollbar, a trackpad and a touch drag have between them.
     *
     * Every scroll position in the document is put back afterwards, the overlay's own
     * included: the keyboard walk that follows starts where opening left the page, and a
     * measurement that moved it would be measuring its own leftovers.
     */
    reach() {
      const overlay = api.overlay;
      if (gone(overlay)) return null;
      const inWindow = (b) =>
        b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth;

      const scrollers = [document.scrollingElement, ...document.querySelectorAll('*')]
        .filter(
          (el) => el && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth),
        )
        .map((el) => [el, el.scrollTop, el.scrollLeft]);

      const controls = [...overlay.querySelectorAll(FOCUSABLE)].filter(shown);
      const outside = [];
      for (const el of controls) {
        if (inWindow(el.getBoundingClientRect())) continue;
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const after = el.getBoundingClientRect();
        outside.push({
          control: named(el),
          sample: quote(el),
          reachable: inWindow(after),
          // Where it sits once everything that could scroll has: a figure a reader can
          // compare with the window height in the report's heading.
          top: Math.round(after.top),
          bottom: Math.round(after.bottom),
        });
      }
      for (const [el, top, left] of scrollers) {
        el.scrollTop = top;
        el.scrollLeft = left;
      }

      const box = overlay.getBoundingClientRect();
      return {
        window: { width: innerWidth, height: innerHeight },
        panel: { height: Math.round(box.height) },
        controls: controls.length,
        outside,
        unreachable: outside.filter((c) => !c.reachable),
      };
    },

    /**
     * What the open overlay holds, as one string, for a caller waiting for it to settle.
     *
     * A panel that fills from a query keeps its shape while the answer is in flight, so
     * asking `detect` twice says a half-drawn dialog has stopped changing. This counts
     * what a measurement is about to read instead: the skeletons it still draws, the
     * markup it holds and the elements a `Tab` could land on.
     */
    settleMark() {
      const overlay = api.overlay;
      if (gone(overlay)) return null;
      const busy = overlay.querySelectorAll('.skeleton, [aria-busy="true"]').length;
      const focusables = [...overlay.querySelectorAll(FOCUSABLE)].filter(shown).length;
      return `${busy}|${overlay.innerHTML.length}|${focusables}`;
    },

    /** Where the last `Tab` landed, seen from the overlay. */
    focusNow() {
      const overlay = api.overlay;
      if (gone(overlay)) return { closed: true };
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) {
        return { where: 'body', signature: 'body' };
      }
      return {
        where: overlay.contains(el) ? 'inside' : 'outside',
        signature: named(el),
        sample: quote(el),
      };
    },

    /**
     * The control inside that says it closes the overlay, focused and ready for a key.
     *
     * Named rather than positional, and never one of the words that commit something: the
     * demo account refuses every write, but a sweep that presses "Supprimer" to find out
     * how a dialog closes is a sweep nobody can run against their own data.
     */
    focusCloser() {
      const overlay = api.overlay;
      if (gone(overlay)) return false;
      const el = [...overlay.querySelectorAll('button:not([disabled]), [role="button"]')].find(
        (node) => {
          const said = words(node);
          if (/supprimer|delete|confirmer|enregistrer|save|valider|payer/i.test(said)) return false;
          return /annuler|fermer|cancel|close|retour/i.test(said);
        },
      );
      if (!el) return false;
      el.focus();
      return overlay.contains(document.activeElement);
    },

    /** After the close: is it gone, and where did focus land. */
    afterClose() {
      const overlay = api.overlay;
      const trigger = api.trigger;
      const el = document.activeElement;
      const isTrigger =
        el === trigger ||
        (trigger &&
          !trigger.isConnected &&
          `${named(el)}|${words(el).slice(0, 40)}` === api.triggerName);
      return {
        closed: gone(overlay),
        focus:
          !el || el === document.body || el === document.documentElement
            ? 'body'
            : isTrigger
              ? 'trigger'
              : overlay && overlay.contains(el)
                ? 'inside the closed overlay'
                : 'elsewhere',
        signature: el && el !== document.body ? named(el) : 'body',
      };
    },

    /**
     * Puts a disclosure back the way it was found, when pressing it opened nothing.
     *
     * The sidebar's own collapse button is one of these, its state is remembered across
     * page loads, and the sweep presses it on the first route it walks. Without this,
     * every route after that one is measured with a sidebar a visitor never collapsed,
     * and the three section headers it holds come back as controls that vanished.
     *
     * Two signals, and no others: `aria-expanded` flipped, or the `aria-label` changed,
     * which is how this app's sidebar button says the same thing ("Déplier le menu"
     * becomes "Replier le menu"). Pressing anything else a second time would be doing it
     * twice rather than undoing it, and a label written in the *text* rather than in an
     * `aria-label` is as often a receipt ("Copié !") as a state.
     */
    restoreIfToggled() {
      const el = api.trigger;
      if (!el || !el.isConnected) return false;
      const flipped =
        (api.expandedBefore !== null && el.getAttribute('aria-expanded') !== api.expandedBefore) ||
        (api.labelBefore !== null && el.getAttribute('aria-label') !== api.labelBefore);
      if (!flipped) return false;
      if (typeof el.click === 'function') el.click();
      else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      return true;
    },

    /** Removes what this file wrote, so nothing here outlives the sweep. */
    clean() {
      for (const el of document.querySelectorAll('[data-dlg-cand]'))
        el.removeAttribute('data-dlg-cand');
      document.getElementById('dialog-sweep-still')?.remove();
    },
  };

  window.__dlg = api;
}

/* ------------------------------------------------------------- the walk, */

/**
 * A route loaded, settled, and marked with the controls worth pressing.
 *
 * Every sweep that opens anything starts here, and none of them may start anywhere else:
 * the marks are what `press` finds a control by, and a page without them answers "gone"
 * to every candidate.
 */
export async function openRouteForOverlays(page, base, route, { timeout, limit }) {
  await openRoute(page, base, route, {
    refusing: 'opening the dialogs of the login form under every route name',
  });
  const { ready, why } = await waitForContent(page, timeout);
  if (!ready) return { ready: false, why };
  await waitForStillness(page);
  await page.evaluate(installOverlayProbe);
  return { ready: true, ...(await prepareRoute(page, limit)) };
}

/**
 * Marks the controls worth pressing again, on the page the last press left behind.
 *
 * What a route costs without this is eleven reloads of a two-hundred-row page on
 * /operations alone. The marks have to be written again rather than trusted: a React
 * re-render can have replaced the nodes the previous ones were on.
 */
export function prepareRoute(page, limit) {
  return page.evaluate(([deny, max]) => window.__dlg.prepare(deny, max), [OVERLAY_DENY, limit]);
}

/**
 * Anything overlay-shaped still drawn, which the next press would be measured under.
 *
 * Asked before every press and not only after a close: a press that opened nothing this
 * walk could name leaves no overlay for the close to work on, and the page keeps it. What
 * that costs is not a stray panel in a report: it is measured content read as
 * unreachable. The three lists of `/dashboard` came back covered, 21 targets, under a
 * `<div class="fixed inset-0 z-10">` measuring 299 by 844: the sidebar's account menu,
 * opened twenty presses earlier, too small to be detected as an overlay and carrying no
 * role and, at the time, no `aria-expanded` for the walk to put back.
 *
 * Two shapes, because the second is what the first missed. A panel with an overlay role
 * is the declared case. The other is the click-catcher every disclosure in this app lays
 * behind its panel: an element with no children, positioned, covering a quarter of the
 * screen or more. That is precisely the thing that takes a press meant for something
 * else, whether or not anything nearby says what it is.
 */
function stillOpen(page) {
  return page.evaluate(() => {
    const OVERLAY =
      'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';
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
}

/**
 * What the press opened, once it has stopped filling.
 *
 * Two questions, not one, and both halves were paid for. The first is whether anything
 * appeared, asked frame by frame so that a press opening nothing is the only one paying
 * the whole ceiling, which is what the fixed wait here used to cost every press.
 *
 * The second is whether what appeared is finished, and it cannot be asked of the
 * detection: a dialog that fills from a query keeps its name, its role and its shape while
 * the answer is in flight, so two readings a frame apart agree about a panel that is still
 * empty. One dialog in this app does exactly that, and it came back with one tab stop
 * instead of two until the panel's own contents were what settled. So the second question
 * is asked of `settleMark`, on the sampling interval `waitForContent` uses and for the
 * same reason: content arrives over hundreds of milliseconds, and two frames are not a
 * window wide enough to notice.
 */
export async function openedOverlay(page, ceiling, settleTimeout) {
  const appeared = Date.now() + ceiling;
  let overlay = null;
  while (Date.now() < appeared) {
    overlay = await page.evaluate(() => window.__dlg.detect()).catch(() => null);
    if (overlay) break;
    await nextPainted(page);
  }
  if (!overlay) return null;

  const settled = Date.now() + settleTimeout;
  let previous = null;
  while (Date.now() < settled) {
    const mark = await page.evaluate(() => window.__dlg.settleMark()).catch(() => null);
    // Gone while it was filling. Whatever it was, a hover card or a panel that closed
    // itself, it is not something a sweep can measure, and saying it opened would file a
    // measurement of the page under its name.
    if (mark === null) return null;
    if (mark === previous) break;
    previous = mark;
    await page.waitForTimeout(SETTLE_SAMPLE);
  }
  return await page.evaluate(() => window.__dlg.detect()).catch(() => null);
}

/**
 * Whether the key that should have closed the overlay closed it, asked until it has.
 *
 * The ceiling is reached only by an overlay that is not closing, which is a finding rather
 * than a slow machine.
 */
export async function closedOverlay(page, ceiling) {
  const deadline = Date.now() + ceiling;
  let state = await page.evaluate(() => window.__dlg.afterClose());
  while (!state.closed && Date.now() < deadline) {
    await nextPainted(page);
    state = await page.evaluate(() => window.__dlg.afterClose());
  }
  return state;
}

/**
 * Presses the controls of one route and hands back each overlay nobody has measured yet.
 *
 * This is the walk every sweep that opens something shares: `dialogs` asks what the
 * keyboard can do in what opens, `contrast` reads its colours on twenty-four palettes,
 * `a11y` asks what a screen reader would announce in it, `touch` measures its tap targets
 * and `keyboard` walks it with the Tab key. They differ in what they ask of an open panel
 * and in nothing else, so what is here is the opening, the closing and the bookkeeping,
 * and the caller does its own measuring in the loop body.
 *
 * `tried` and `seen` are the caller's, because their scope is the caller's: they are
 * carried across a whole run in every sweep but `touch`, which walks a phone and a tablet
 * and where a panel measured on one says nothing about the other.
 *
 * `tally` is filled as the walk goes: `clicks`, `repeats`, and `unmeasured` when the route
 * could not be opened again. A caller reads it after its loop, and a walk that stopped
 * early has left in it whatever it had measured until then.
 */
export async function* eachOverlay(
  page,
  route,
  { open, tried, seen, tally, tries, limit, openWait, settleTimeout },
) {
  let opened = await open();
  if (!opened.ready) {
    tally.unmeasured = opened.why;
    return;
  }

  const restart = async () => {
    opened = await open();
    if (opened.ready) return true;
    tally.unmeasured = opened.why;
    return false;
  };

  for (const candidate of opened.candidates) {
    const history = tried.get(candidate.signature) ?? { tries: 0, opened: 0 };
    if (history.opened === 0 && history.tries >= tries) continue;

    if (await stillOpen(page)) {
      if (!(await restart())) return;
    }
    const before = page.url();
    const click = await page.evaluate((s) => window.__dlg.press(s), candidate.signature);
    if (click.gone) continue;
    tally.clicks += 1;
    history.tries += 1;
    tried.set(candidate.signature, history);

    const overlay = await openedOverlay(page, openWait, settleTimeout);
    if (!overlay) {
      // Nothing on top. If the press navigated, the page the next candidate's mark was
      // written on is gone, so the route is started again; otherwise a disclosure it
      // flipped is put back.
      if (page.url() !== before) {
        if (!(await restart())) return;
      } else {
        await page.evaluate(() => window.__dlg.restoreIfToggled());
      }
      continue;
    }
    history.opened += 1;
    tried.set(candidate.signature, history);

    if (seen.has(overlay.signature)) {
      tally.repeats += 1;
    } else {
      seen.add(overlay.signature);
      yield { overlay, candidate };
    }

    // The next candidate has to be pressed on a page in a known state: Escape, then the
    // control inside that says it closes it.
    await page.keyboard.press('Escape');
    let state = await closedOverlay(page, openWait);
    if (!state.closed) {
      const closer = await page.evaluate(() => window.__dlg.focusCloser());
      if (closer) {
        await page.keyboard.press('Enter');
        state = await closedOverlay(page, openWait);
      }
    }
    // Closed is not the same as nothing left open: `afterClose` speaks for the panel this
    // press opened, and `stillOpen` for the page it leaves behind. An overlay that closed
    // leaves the page as it was, and only the marks need writing again, since a React
    // re-render can have replaced the nodes they were on.
    if (state.closed && !(await stillOpen(page))) {
      opened = { ...opened, ...(await prepareRoute(page, limit)) };
    } else if (!(await restart())) {
      return;
    }
  }
}
