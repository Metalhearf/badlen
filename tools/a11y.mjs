/**
 * Accessible-name sweep: what a screen reader announces on every page of a running Badlen.
 *
 * A control with no accessible name is announced as "button" and nothing else. That is a
 * fact about the product, not an opinion about it: WCAG 4.1.2 asks every user-interface
 * component for a name, and whether one exists is computable. This walks the pages and
 * reports the ones that have none.
 *
 * ## Why Chrome computes the names, and not this file
 *
 * The accessible name of an element is the result of a specification with eight steps and
 * a dozen exceptions (`aria-labelledby` then `aria-label` then the native mechanism, a
 * `<label>` by `for` or by ancestry, an `alt`, a `<title>` child of an `<svg>`, the text
 * content, a `title` attribute as the last resort, each with its own rules about hidden
 * subtrees). Every hand-rolled version of it is a source of findings that are not defects
 * and of defects that are not findings, and this run has already paid for seven
 * measurement bugs of that shape in the contrast sweep.
 *
 * So nothing here computes a name. `Accessibility.getFullAXTree` is asked for the tree
 * the browser hands to assistive technology, and the names in it are the names announced.
 * The DOM is only reached afterwards, through `DOM.describeNode`, and only to say *which*
 * element a nameless node was, so the finding names a component a reader can go and fix.
 *
 * ## What it reports
 *
 *  - **A tab stop that announces nothing**: an element a tab lands on whose accessible
 *    name is empty *and* which holds no words of its own. This is measured on the tab
 *    order rather than on a list of roles, because the roles a tab stop can carry are not
 *    a closed set: a `<g>` inside a chart is announced as "group", and a nameless group
 *    one can focus is as silent as a nameless button. Whether the element is in the tab
 *    order is read from the page (a negative `tabindex`, a `disabled`, an `inert` ancestor
 *    and a box of no size are all out of it) and the name is read from the browser's
 *    accessibility tree.
 *
 *    The "no words of its own" half is what keeps this from inventing defects. An empty
 *    accessible *name* is not silence: a reader landing on a nameless `<span tabindex=0>`
 *    reads what is inside it, and the glossary terms of this app are exactly that shape.
 *    The one role that stays a finding whatever it contains is `application`, which tells
 *    a screen reader to stop reading and hand every key to the page: its contents are not
 *    an announcement, so a nameless one is silent even when it is full of words.
 *  - **A tab stop absent from the accessibility tree**: the same walk, for elements whose
 *    node is ignored by assistive technology — inside `aria-hidden`, or made presentational
 *    by a role. The keyboard reaches them and a screen reader is told they do not exist.
 *  - **No accessible name**: a node whose role is an interactive one (a button, a link, a
 *    field, a tab, a switch…) or an image, exposed to assistive technology, whose name is
 *    empty. This covers what the tab order cannot: an `<img>` is not focusable.
 *  - **A table with no header cell**: a `<table>` with more than one row and no `<th>` nor
 *    `role="columnheader"`, whose cells therefore have nothing to be announced with.
 *
 * ## What a click opens: `OVERLAYS=1`
 *
 * Everything above is measured on a page nobody has touched, so a dialog that is not open
 * is in no tree and in no line of the report. With `OVERLAYS=1` the run presses the
 * controls of each route instead, and asks the same four questions of what appears: the
 * close cross of a dialog, the fields of a drawer and the entries of a menu are exactly
 * the shape of control that reaches a page with no name. The pressing is
 * `tools/lib/badlen-overlays.mjs`, shared with `dialogs.mjs` and `contrast.mjs` so that
 * the three sweeps open the same panels the same way.
 *
 * Inside an overlay the collection is bounded to the panel (`data-a11y-in`), so the two
 * hundred rows of `/transactions` are not measured a second time under the name of the
 * dialog sitting in front of them, and an overlay whose signature has already been
 * measured on another route is opened and skipped.
 *
 * ## What it cannot see
 *
 * A tooltip nobody has hovered, and a panel behind a control that commits something (the
 * walk never presses "Supprimer"). What `OVERLAYS=1` opened is printed at the end of the
 * run, which is the only way to tell a panel that has nothing to report from a panel that
 * was never opened.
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
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'a11y-out');
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
/** How long a route gets to show real content before it is filed as unmeasured. */
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
/** Set ROUTES to measure a subset; it also turns link discovery off. */
const ROUTES_OVERRIDE = process.env.ROUTES ? process.env.ROUTES.split(',') : null;
/** The viewport. Wide by default: a narrow one hides the tables behind a card layout. */
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/** Press the controls of each route and measure what they open, instead of the page. */
const OVERLAYS = process.env.OVERLAYS === '1';
/** How long an overlay gets to be drawn after the control that opens it was pressed. */
const OPEN_WAIT = Number(process.env.OPEN_WAIT ?? 350);
/** Controls pressed per route, at most. Eighty covers every page of this app. */
const MAX_CANDIDATES = Number(process.env.MAX_CANDIDATES ?? 80);
/** A control that has never opened anything is pressed on this many routes, then dropped. */
const TRIES_PER_SIGNATURE = Number(process.env.TRIES_PER_SIGNATURE ?? 2);

/**
 * The roles that owe a name.
 *
 * ARIA divides roles into those whose name comes from the author and those whose name may
 * come from their content; both of these owe *a* name. The list is the widgets this app
 * can draw plus `image`, and deliberately not `generic`, `text`, `paragraph` or the
 * landmarks, whose emptiness is not a defect.
 *
 * `image` is here because an `<img>` with no `alt` is announced by its file name, while an
 * `<img alt="">` is dropped from the tree entirely and never reaches this list: the
 * decorative ones are already exempt by the time the roles are read.
 */
const ROLES_OWING_A_NAME = new Set([
  'button',
  'checkbox',
  'combobox',
  'image',
  'link',
  'listbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);

/* ----------------------------------------------------------------- the walk -- */

/** `[k, v, k, v, …]`, which is how `DOM.describeNode` hands attributes back. */
function attributesOf(node) {
  const attrs = {};
  const list = node.attributes ?? [];
  for (let i = 0; i < list.length; i += 2) attrs[list[i]] = list[i + 1];
  return attrs;
}

/**
 * What names the component in the report: its tag, the classes that describe it, and the
 * first attribute that says what it is for.
 *
 * The utility classes are cut down to the ones that carry meaning, because a Tailwind
 * element carries twenty and the point of a signature is that two readings of the same
 * component collapse into one line.
 */
function signatureOf(node) {
  const attrs = attributesOf(node);
  const tag = (node.nodeName ?? '').toLowerCase();
  const classes = (attrs.class ?? '')
    .split(/\s+/)
    .filter(
      (c) =>
        c &&
        !/^(?:[a-z-]*:)*(?:m|p|w|h|gap|flex|grid|text|bg|border|rounded|shadow|opacity|z|top|left|right|bottom|inset|min|max|space|leading|tracking|justify|items|self|col|row|order|overflow|transition|duration|ease|animate|hover|focus|active|disabled|group|sr)[-[]/.test(
          c,
        ),
    )
    .slice(0, 3)
    .join('.');
  const said = attrs.type ? `[type=${attrs.type}]` : attrs.role ? `[role=${attrs.role}]` : '';
  return `${tag}${classes ? '.' + classes : ''}${said}`;
}

/**
 * Enough of the element to recognise it in the source, and never a whole subtree.
 *
 * The marks this file writes are taken back out: a report quoting `data-a11y-in=""` inside
 * every tag quotes the sweep and not the app, and the reader who greps for that line in the
 * sources finds nothing.
 */
function sampleOf(html) {
  const flat = (html ?? '')
    .replace(/\s*data-a11y-(?:in|stop)(?:="[^"]*")?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > 180 ? flat.slice(0, 177) + '…' : flat;
}

/**
 * Marks every element a tab can land on, and says what each one is.
 *
 * Run in the page rather than deduced from the accessibility tree, for two reasons. An
 * element hidden from assistive technology has no name and no role there — its absence is
 * the whole finding — so the tree cannot be the list. And three of the things that take an
 * element out of the tab order are not on the element: an `inert` ancestor, a box of no
 * size, and a `visibility: hidden` inherited from above.
 *
 * The marks are what lets the two halves meet: `data-a11y-stop` is a numbered attribute,
 * so the same elements can be asked for again through the protocol and matched to their
 * node in the tree. They are removed at the end of the route.
 *
 * With `scoped`, the root is the overlay the walk has just opened rather than the
 * document, and every element inside it is marked `data-a11y-in`: that mark is what the
 * second half of the measure, which reads the whole accessibility tree, uses to tell the
 * panel apart from the page it sits on.
 */
function tagTabStops(scoped) {
  const root = scoped ? window.__dlg?.overlay : document;
  if (!root) return [];
  if (scoped) {
    root.setAttribute('data-a11y-in', '');
    for (const el of root.querySelectorAll('*')) el.setAttribute('data-a11y-in', '');
  }
  const FOCUSABLE =
    'a[href], area[href], button, input, select, textarea, summary, [tabindex], audio[controls], video[controls], [contenteditable=""], [contenteditable="true"]';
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
    return `${el.tagName.toLowerCase()}${keep ? '.' + keep : ''}`;
  };
  const stops = [];
  for (const el of root.querySelectorAll(FOCUSABLE)) {
    if (el.disabled) continue;
    if (el.hasAttribute('tabindex') && Number(el.getAttribute('tabindex')) < 0) continue;
    if (el.closest('[inert]')) continue;
    // Not drawn: a tab does not land on it either, and this is the shape every closed
    // drawer and every unopened dialog in this app has.
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) continue;
    if (getComputedStyle(el).visibility === 'hidden') continue;
    const index = stops.length;
    const hider = el.closest('[aria-hidden="true"], [role="presentation"], [role="none"]');
    stops.push({
      index,
      signature: named(el),
      hiddenBy: hider
        ? `${named(hider)}${hider.getAttribute('aria-hidden') === 'true' ? '[aria-hidden]' : `[role=${hider.getAttribute('role')}]`}`
        : null,
      // Read before the mark is written, so the report quotes the element as the app
      // ships it and not as this file left it.
      sample: (el.outerHTML || '')
        .replace(/\s*data-a11y-(?:in|stop)(?:="[^"]*")?/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 170),
      // What a reader announces when nothing else names the element. `innerText` is the
      // rendered text, so a word hidden by `display: none` inside is not counted;
      // `textContent` is used for SVG, where `innerText` is empty by definition.
      words: (el.innerText || el.textContent || '').trim().length,
    });
    el.setAttribute('data-a11y-stop', String(index));
  }
  return stops;
}

function untagTabStops() {
  for (const el of document.querySelectorAll('[data-a11y-stop]')) {
    el.removeAttribute('data-a11y-stop');
  }
  for (const el of document.querySelectorAll('[data-a11y-in]')) {
    el.removeAttribute('data-a11y-in');
  }
}

/**
 * Tables whose cells have nothing to be announced with.
 *
 * A screen reader reads a data cell as "column header, value"; with no header cell in the
 * table there is no first half, and a row of nine numbers is announced as nine numbers.
 * One row is not a table in that sense (this app draws single-row layouts as tables in a
 * few places), so the floor is two.
 */
function tablesWithoutHeaders(scoped) {
  const root = scoped ? window.__dlg?.overlay : document;
  if (!root) return [];
  const out = [];
  for (const table of root.querySelectorAll('table')) {
    const box = table.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    if (table.rows.length < 2) continue;
    if (table.querySelector('th, [role="columnheader"], [role="rowheader"]')) continue;
    const first = table.rows[0];
    out.push({
      signature: `table${table.className ? '.' + table.className.split(/\s+/).slice(0, 2).join('.') : ''}`,
      rows: table.rows.length,
      columns: first ? first.cells.length : 0,
      sample: (first?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    });
  }
  return out;
}

/* -------------------------------------------------------------- the measure -- */

/**
 * The four questions, asked of whatever is drawn right now.
 *
 * `scoped` bounds every one of them to the overlay the walk has just opened; without it
 * they are asked of the whole document, which is the sweep at rest.
 */
async function inspect(page, client, scoped = false) {
  const stops = await page.evaluate(tagTabStops, scoped);
  const { nodes } = await client.send('Accessibility.getFullAXTree');
  const byBackendId = new Map();
  for (const node of nodes) {
    if (node.backendDOMNodeId !== undefined) byBackendId.set(node.backendDOMNodeId, node);
  }

  /* -- the tab order, element by element, matched to what the tree says about it -- */
  const { root } = await client.send('DOM.getDocument', { depth: -1 });
  // The panel and everything under it, by the id the accessibility tree uses. Asked node
  // by node rather than deduced from the tree's own parent links, because an element the
  // browser ignores has no place in that tree and the marks are on the DOM.
  let inScope = null;
  if (scoped) {
    const marked = await client.send('DOM.querySelectorAll', {
      nodeId: root.nodeId,
      selector: '[data-a11y-in]',
    });
    inScope = new Set();
    for (const nodeId of marked.nodeIds) {
      const described = await client.send('DOM.describeNode', { nodeId }).catch(() => null);
      if (described) inScope.add(described.node.backendNodeId);
    }
  }
  const { nodeIds } = await client.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: '[data-a11y-stop]',
  });
  const silent = [];
  const hidden = [];
  let spoken = 0;
  for (const nodeId of nodeIds) {
    const described = await client.send('DOM.describeNode', { nodeId }).catch(() => null);
    if (!described) continue;
    const index = Number(attributesOf(described.node)['data-a11y-stop']);
    const stop = stops[index];
    if (!stop) continue;
    const ax = byBackendId.get(described.node.backendNodeId);
    if (!ax || ax.ignored) {
      const why = (ax?.ignoredReasons ?? []).map((r) => r.name).join(', ');
      hidden.push({ ...stop, why: why || 'no node in the accessibility tree' });
      continue;
    }
    if ((ax.name?.value ?? '').trim()) continue;
    const role = ax.role?.value ?? '?';
    // Nameless, but a reader landing on it reads what is inside. Counted, not reported.
    if (stop.words > 0 && role !== 'application') {
      spoken += 1;
      continue;
    }
    silent.push({ ...stop, role });
  }

  /* -- and the things a tab never reaches, which owe a name all the same -- */
  let exposed = 0;
  const nameless = [];
  for (const node of nodes) {
    const role = node.role?.value;
    if (!role || !ROLES_OWING_A_NAME.has(role)) continue;
    if (node.ignored) continue;
    // Bounded to the panel: the accessibility tree is the whole document even when the
    // measure is of a dialog, and counting the page behind it under the dialog's name
    // would report the same two hundred rows once per overlay.
    if (inScope && !inScope.has(node.backendDOMNodeId)) continue;
    exposed += 1;
    const name = (node.name?.value ?? '').trim();
    if (name) continue;
    if (!node.backendDOMNodeId) continue;
    const described = await client
      .send('DOM.describeNode', { backendNodeId: node.backendDOMNodeId })
      .catch(() => null);
    if (!described) continue;
    // Already counted as a silent tab stop, where the same element is named by the tab
    // order it sits in: one element, one finding.
    if (attributesOf(described.node)['data-a11y-stop'] !== undefined) continue;
    const html = await client
      .send('DOM.getOuterHTML', { backendNodeId: node.backendDOMNodeId })
      .catch(() => ({ outerHTML: '' }));
    nameless.push({
      role,
      signature: signatureOf(described.node),
      sample: sampleOf(html.outerHTML),
    });
  }

  const tables = await page.evaluate(tablesWithoutHeaders, scoped).catch(() => []);
  await page.evaluate(untagTabStops).catch(() => {});
  return { stops: stops.length, spoken, exposed, silent, hidden, nameless, tables };
}

async function measureRoute(page, client, route) {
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
  return { route, ...(await inspect(page, client)) };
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
 * Presses the controls of one route and asks the four questions of what appears.
 *
 * `tried` and `seen` are carried across the whole run: a control that has opened nothing
 * on two routes is dropped, and a panel already measured elsewhere is opened, counted as a
 * repeat and closed. The dialog of `/comptes` is the same dialog on every account page.
 */
async function measureRouteOverlays(page, client, route, tried, seen) {
  let opened = await openRouteForOverlays(page, route);
  if (!opened.ready) return { route, unmeasured: opened.why };

  const silent = [];
  const hidden = [];
  const nameless = [];
  const tables = [];
  const found = [];
  let stops = 0;
  let spoken = 0;
  let exposed = 0;
  let clicks = 0;
  let repeats = 0;
  for (const candidate of opened.candidates) {
    const history = tried.get(candidate.signature) ?? { tries: 0, opened: 0 };
    if (history.opened === 0 && history.tries >= TRIES_PER_SIGNATURE) continue;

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
      const inside = await inspect(page, client, true);
      const where = overlay.name || overlay.signature;
      stops += inside.stops;
      spoken += inside.spoken;
      exposed += inside.exposed;
      for (const x of inside.silent) silent.push({ ...x, overlay: where });
      for (const x of inside.hidden) hidden.push({ ...x, overlay: where });
      for (const x of inside.nameless) nameless.push({ ...x, overlay: where });
      for (const x of inside.tables) tables.push({ ...x, overlay: where });
      found.push({
        signature: overlay.signature,
        name: overlay.name,
        role: overlay.role,
        stops: inside.stops,
        exposed: inside.exposed,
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
    if (state.closed) {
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
    stops,
    spoken,
    exposed,
    silent,
    hidden,
    nameless,
    tables,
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
  const context = await browser.newContext({
    storageState: session,
    viewport: { width: WIDTH, height: HEIGHT },
    locale: 'fr-FR',
  });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('Accessibility.enable');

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
  }
  console.log(`${routes.length} route(s)\n`);

  /** Signature -> how many routes have pressed it, for the overlay walk. */
  const tried = new Map();
  /** Overlay signatures already measured: the same panel is the same panel. */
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
        `: ${OVERLAYS ? `${result.clicks} control(s) pressed, ${result.overlays.length} overlay(s) measured${result.repeats ? `, ${result.repeats} already measured elsewhere` : ''}, ` : ''}` +
          `${result.stops} tab stop(s), ${result.silent.length} silent, ${result.hidden.length} ` +
          `hidden from a reader, ${result.nameless.length} nameless elsewhere, ` +
          `${result.tables.length} headerless table(s)`,
      );
    }
  }
} catch (e) {
  stopped = e;
} finally {
  await browser.close();
}

/* ------------------------------------------------------------- the report -- */

console.log('\n' + '='.repeat(78));
console.log(
  `ACCESSIBLE-NAME SWEEP of ${BASE} at ${WIDTH}px${OVERLAYS ? ', inside what a click opens' : ''}`,
);
console.log('='.repeat(78));

// Said here and not only at the end, because a partial report reads exactly like a
// complete one: the routes the run never reached leave no line anywhere below.
if (stopped) {
  console.log(
    `\nINCOMPLETE. The run stopped after ${results.length} route(s): ${stopped.message}\n` +
      `Everything below is what it had measured by then, and says nothing about the rest.`,
  );
}

const unmeasured = results.filter((r) => r.unmeasured);
if (unmeasured.length) {
  console.log('\nPAGES NEVER MEASURED, and their silence below means nothing\n');
  for (const r of unmeasured) console.log(`  /${r.route || 'dashboard'}: ${r.unmeasured}`);
}

/** One component nameless on nine routes is one defect, not nine. */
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
  `      ${g.routes.size} route(s): ${[...g.routes].slice(0, 5).join(', ')}` +
  `${g.routes.size > 5 ? ', …' : ''}`;
/** The panel a finding was found in, when the run was the one that opens them. */
const panel = (g) => (g.overlay ? ` in « ${g.overlay} »` : '');

const silent = group(
  results.flatMap((r) => withRoute(r, r.silent)),
  (x) => `${x.signature}|${x.role}|${x.overlay ?? ''}`,
);
console.log(
  `\nTAB STOPS THAT ANNOUNCE NOTHING: ${silent.length} component(s), ` +
    `${silent.reduce((n, g) => n + g.n, 0)} tab stop(s)\n`,
);
for (const g of silent) {
  console.log(
    `  ${g.signature}${panel(g)} — announced as "${g.role}" with no name, ${g.n} tab stop(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!silent.length) console.log('  every tab stop has a name.');

const hidden = group(
  results.flatMap((r) => withRoute(r, r.hidden)),
  (x) => `${x.signature}|${x.hiddenBy ?? x.why}|${x.overlay ?? ''}`,
);
console.log(
  `\nTAB STOPS ABSENT FROM THE ACCESSIBILITY TREE: ${hidden.length} component(s), ` +
    `${hidden.reduce((n, g) => n + g.n, 0)} tab stop(s)\n`,
);
for (const g of hidden) {
  console.log(
    `  ${g.signature}${panel(g)}${g.hiddenBy ? ` inside ${g.hiddenBy}` : ''} — ${g.why}, ` +
      `${g.n} tab stop(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!hidden.length) console.log('  every tab stop is in the tree.');

const nameless = group(
  results.flatMap((r) => withRoute(r, r.nameless)),
  (x) => `${x.signature}|${x.role}|${x.overlay ?? ''}`,
);
console.log(
  `\nNO ACCESSIBLE NAME, OUTSIDE THE TAB ORDER: ${nameless.length} component(s), ` +
    `${nameless.reduce((n, g) => n + g.n, 0)} element(s)\n`,
);
for (const g of nameless) {
  console.log(`  ${g.role}: ${g.signature}${panel(g)} — ${g.n} element(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!nameless.length) console.log('  every exposed control and image has a name.');

const tables = group(
  results.flatMap((r) => withRoute(r, r.tables)),
  (x) => `${x.signature}|${x.columns}|${x.overlay ?? ''}`,
);
console.log(`\nTABLES WITH NO HEADER CELL: ${tables.length} component(s)\n`);
for (const g of tables) {
  console.log(
    `  ${g.signature}${panel(g)}: ${g.rows} rows x ${g.columns} columns, ${g.n} occurrence(s)`,
  );
  console.log(where(g));
  console.log(`      first row: « ${g.sample} »`);
}
if (!tables.length) console.log('  every table drawn has header cells.');

const measured = results.filter((r) => !r.unmeasured);

// Printed whatever it found, and this is the point of it: a panel with nothing to report
// and a panel nobody opened leave the same blank above, and only this list tells them
// apart.
if (OVERLAYS) {
  const opened = results.flatMap((r) => withRoute(r, r.overlays));
  console.log(`\nWHAT WAS OPENED: ${opened.length} distinct overlay(s)\n`);
  for (const o of opened) {
    console.log(
      `  « ${o.name || o.signature} » (${o.role ?? 'no role'}) on ${o.route}, from "${o.trigger}"`,
    );
    console.log(`      ${o.stops} tab stop(s), ${o.exposed} control(s) and image(s) exposed`);
  }
  if (!opened.length)
    console.log('  nothing opened: every section above is empty for that reason.');
}

console.log(
  `\n${measured.length} route(s) measured, ` +
    `${measured.reduce((n, r) => n + (r.stops ?? 0), 0)} tab stop(s) walked ` +
    `(${measured.reduce((n, r) => n + (r.spoken ?? 0), 0)} of them with no accessible name ` +
    `and words of their own, which a reader reads out) and ` +
    `${measured.reduce((n, r) => n + (r.exposed ?? 0), 0)} control(s) and image(s) exposed to ` +
    `assistive technology` +
    (OVERLAYS
      ? `, inside ${results.reduce((n, r) => n + (r.overlays?.length ?? 0), 0)} overlay(s) ` +
        `opened by ${results.reduce((n, r) => n + (r.clicks ?? 0), 0)} press(es). The pages ` +
        `themselves are measured by the same run without OVERLAYS=1.`
      : `. A menu that is closed and a dialog that is not open are not in the tree, so they ` +
        `are in no line above.`),
);

if (writing) {
  const file = join(OUT_DIR, OVERLAYS ? 'a11y-overlays.json' : 'a11y.json');
  await writeFile(
    file,
    JSON.stringify({ base: BASE, width: WIDTH, overlays: OVERLAYS, results }, null, 2),
  );
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
