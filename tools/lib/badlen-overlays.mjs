/**
 * Opening what sits on top of a page: dialogs, drawers and menus, found by pressing.
 *
 * Two sweeps need this. `dialogs.mjs` asks what the keyboard can do once an overlay is
 * open; `contrast.mjs`, with `OVERLAYS=1`, asks what its colours read at on the
 * twenty-four palettes. Both have to press the same controls in the same way to get
 * there, and a second copy of that walk would start over the history this directory has
 * already paid for once: the sign-in was duplicated, drifted, and reported the login form
 * under forty route names. So the walk is written here, once.
 *
 * What is here is only the opening: marking the controls worth pressing, pressing one,
 * and saying what appeared. What to ask of what appeared belongs to the caller.
 */

/** Signing out would make every route after it the login form under another name. */
export const OVERLAY_DENY = 'd[ée]connex|logout|sign out';

/**
 * Everything this sweep does inside the page, installed once per page load on `window`.
 *
 * One bootstrap rather than a function per `page.evaluate` call: an evaluated function is
 * serialised alone, without anything it closes over, so helpers shared by four of them
 * have to live in the page. It also gives the walk somewhere to keep the two references it
 * needs between round trips — the control that was pressed and the overlay that appeared.
 */
export function installOverlayProbe() {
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
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]';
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
   * connected, and asking `isConnected` says every one of them stayed open. The probe page
   * closes its dialogs that way and this sweep reported its good dialog as a keyboard trap
   * until the question became "is it still drawn".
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
      // mounts this app's dialogs when they open, so the two lists are the same here — but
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
      // and calling it stopped the first full run seventeen routes in.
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
        role: pick.getAttribute('role'),
        modal: pick.getAttribute('aria-modal') === 'true',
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
     * Two signals, and no others: `aria-expanded` flipped, or the `aria-label` changed —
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
