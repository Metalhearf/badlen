/**
 * Overlay sweep: what the keyboard can do once a dialog, a drawer or a menu is open.
 *
 * The four sweeps written before this one all measure a page nobody has touched.
 * `keyboard.mjs` says so in its own header: "a dialog that is not open and a menu that is
 * closed, and therefore the two questions those ask: whether focus is held inside them
 * while they are open, and whether it is handed back to the trigger when they close".
 * This file is that walk. It presses a control, waits to see whether something opened on
 * top of the page, and then asks four questions of what it finds, all four of them facts:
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
 *
 * ## Why the openers are discovered and not written down
 *
 * A list of "click this on that page" would be a second inventory to keep, and this
 * repository has already paid for one list that was quietly wrong: `/comptes-v2` became a
 * redirect and twenty pages sat in no sweep at all for months, with every report looking
 * exactly as clean as a complete one. So nothing is written down here. On each route every
 * enabled control that is not a link is pressed, one at a time, and whatever appears on
 * top of the page is measured. A control that opens nothing costs one click and the page
 * is reloaded only when something opened or when the click navigated.
 *
 * Links are left alone because a link is a page and not an overlay, and the signing-out
 * control is left alone because every route after it would be the login form measured
 * under another name — the failure this directory has paid for six times.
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
  SessionLost,
  signInOnce,
  STATIC_ROUTES,
  waitForContent,
} from './lib/badlen-page.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'dialogs-out');
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
const ROUTES_OVERRIDE = process.env.ROUTES ? process.env.ROUTES.split(',') : null;
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/** How long an overlay is given to appear after the click that should open it. */
const OPEN_WAIT = Number(process.env.OPEN_WAIT ?? 350);
/** `Tab` presses inside one overlay before the walk is called a lap. */
const MAX_TABS = Number(process.env.MAX_TABS ?? 40);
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

/* ------------------------------------------------------------- in the page -- */

/**
 * Everything this sweep does inside the page, installed once per page load on `window`.
 *
 * One bootstrap rather than a function per `page.evaluate` call: an evaluated function is
 * serialised alone, without anything it closes over, so helpers shared by four of them
 * have to live in the page. It also gives the walk somewhere to keep the two references it
 * needs between round trips — the control that was pressed and the overlay that appeared.
 */
function installProbe() {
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

/* -------------------------------------------------------------- the measure -- */

/** Signing out would make every route after it the login form under another name. */
const DENY = 'd[ée]connex|logout|sign out';

async function openRoute(page, route) {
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
  await page.evaluate(installProbe);
  const prepared = await page.evaluate(
    ([deny, limit]) => window.__dlg.prepare(deny, limit),
    [DENY, MAX_CANDIDATES],
  );
  return { ready: true, ...prepared };
}

/**
 * The four questions, asked of one open overlay.
 *
 * In this order because each one leaves the page where the next one has to start: the walk
 * begins wherever opening left focus, and the close has to happen with focus inside.
 */
async function measureOverlay(page, overlay) {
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
    await page.waitForTimeout(150);
    state = await page.evaluate(() => window.__dlg.afterClose());
    escapeCloses = state.closed;
    if (escapeCloses) closedBy = 'Escape';
    else {
      // Focus put inside on purpose, so that "is it handed back" is asked of every
      // overlay the same way, including the ones that never took focus themselves.
      const closer = await page.evaluate(() => window.__dlg.focusCloser());
      if (closer) {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(250);
        state = await page.evaluate(() => window.__dlg.afterClose());
        if (state.closed) closedBy = 'the control inside it that says it closes it';
      }
    }
  }
  if (closedByTab) state = await page.evaluate(() => window.__dlg.afterClose());

  return {
    ...overlay,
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
  let opened = await openRoute(page, route);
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
    await page.waitForTimeout(OPEN_WAIT);

    const overlay = await page.evaluate(() => window.__dlg.detect()).catch(() => null);
    if (!overlay) {
      // Nothing on top. If the click navigated, the page the next candidate's mark was
      // written on is gone, so the route is started again.
      if (page.url() !== before) {
        opened = await openRoute(page, route);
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
    // reloads of a two-hundred-row page on /transactions alone.
    if (measured.closedBy) {
      opened = await page
        .evaluate(([deny, limit]) => window.__dlg.prepare(deny, limit), [DENY, MAX_CANDIDATES])
        .then((prepared) => ({ ready: true, ...prepared }));
    } else {
      opened = await openRoute(page, route);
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
    console.log(`${discovered.length} address(es) discovered under /comptes:`);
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
      console.log(
        `: ${result.clicks} control(s) pressed, ${result.found.length} overlay(s), ` +
          `${bad} with a keyboard defect` +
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

/* ------------------------------------------------------------- the report -- */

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
