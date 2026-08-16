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
 * ## What it cannot see
 *
 * A page at rest. A menu that is closed, a dialog that is not open and a tooltip nobody
 * has hovered are not in the tree, so they are not in the report: their silence here says
 * nothing. Opening each of them is a walk of its own and belongs in the keyboard sweep.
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

/** Enough of the element to recognise it in the source, and never a whole subtree. */
function sampleOf(html) {
  const flat = (html ?? '').replace(/\s+/g, ' ').trim();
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
 */
function tagTabStops() {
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
  for (const el of document.querySelectorAll(FOCUSABLE)) {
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
      sample: (el.outerHTML || '').replace(/\s+/g, ' ').slice(0, 170),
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
}

/**
 * Tables whose cells have nothing to be announced with.
 *
 * A screen reader reads a data cell as "column header, value"; with no header cell in the
 * table there is no first half, and a row of nine numbers is announced as nine numbers.
 * One row is not a table in that sense (this app draws single-row layouts as tables in a
 * few places), so the floor is two.
 */
function tablesWithoutHeaders() {
  const out = [];
  for (const table of document.querySelectorAll('table')) {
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

  const stops = await page.evaluate(tagTabStops);
  const { nodes } = await client.send('Accessibility.getFullAXTree');
  const byBackendId = new Map();
  for (const node of nodes) {
    if (node.backendDOMNodeId !== undefined) byBackendId.set(node.backendDOMNodeId, node);
  }

  /* -- the tab order, element by element, matched to what the tree says about it -- */
  const { root } = await client.send('DOM.getDocument', { depth: -1 });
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

  const tables = await page.evaluate(tablesWithoutHeaders).catch(() => []);
  await page.evaluate(untagTabStops).catch(() => {});
  return { route, stops: stops.length, spoken, exposed, silent, hidden, nameless, tables };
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

  for (const [index, route] of routes.entries()) {
    const label = route || 'dashboard';
    process.stdout.write(`[${index + 1}/${routes.length}] /${label} `);
    const result = await measureRoute(page, client, route);
    results.push(result);
    if (result.unmeasured) console.log(`: NOT MEASURED, ${result.unmeasured}`);
    else {
      console.log(
        `: ${result.stops} tab stop(s), ${result.silent.length} silent, ${result.hidden.length} ` +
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
console.log(`ACCESSIBLE-NAME SWEEP of ${BASE} at ${WIDTH}px`);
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

const silent = group(
  results.flatMap((r) => withRoute(r, r.silent)),
  (x) => `${x.signature}|${x.role}`,
);
console.log(
  `\nTAB STOPS THAT ANNOUNCE NOTHING: ${silent.length} component(s), ` +
    `${silent.reduce((n, g) => n + g.n, 0)} tab stop(s)\n`,
);
for (const g of silent) {
  console.log(`  ${g.signature} — announced as "${g.role}" with no name, ${g.n} tab stop(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!silent.length) console.log('  every tab stop has a name.');

const hidden = group(
  results.flatMap((r) => withRoute(r, r.hidden)),
  (x) => `${x.signature}|${x.hiddenBy ?? x.why}`,
);
console.log(
  `\nTAB STOPS ABSENT FROM THE ACCESSIBILITY TREE: ${hidden.length} component(s), ` +
    `${hidden.reduce((n, g) => n + g.n, 0)} tab stop(s)\n`,
);
for (const g of hidden) {
  console.log(
    `  ${g.signature}${g.hiddenBy ? ` inside ${g.hiddenBy}` : ''} — ${g.why}, ${g.n} tab stop(s)`,
  );
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!hidden.length) console.log('  every tab stop is in the tree.');

const nameless = group(
  results.flatMap((r) => withRoute(r, r.nameless)),
  (x) => `${x.signature}|${x.role}`,
);
console.log(
  `\nNO ACCESSIBLE NAME, OUTSIDE THE TAB ORDER: ${nameless.length} component(s), ` +
    `${nameless.reduce((n, g) => n + g.n, 0)} element(s)\n`,
);
for (const g of nameless) {
  console.log(`  ${g.role}: ${g.signature} — ${g.n} element(s)`);
  console.log(where(g));
  console.log(`      « ${g.sample} »`);
}
if (!nameless.length) console.log('  every exposed control and image has a name.');

const tables = group(
  results.flatMap((r) => withRoute(r, r.tables)),
  (x) => x.signature + '|' + x.columns,
);
console.log(`\nTABLES WITH NO HEADER CELL: ${tables.length} component(s)\n`);
for (const g of tables) {
  console.log(`  ${g.signature}: ${g.rows} rows x ${g.columns} columns, ${g.n} occurrence(s)`);
  console.log(where(g));
  console.log(`      first row: « ${g.sample} »`);
}
if (!tables.length) console.log('  every table drawn has header cells.');

const measured = results.filter((r) => !r.unmeasured);
console.log(
  `\n${measured.length} route(s) measured, ` +
    `${measured.reduce((n, r) => n + (r.stops ?? 0), 0)} tab stop(s) walked ` +
    `(${measured.reduce((n, r) => n + (r.spoken ?? 0), 0)} of them with no accessible name ` +
    `and words of their own, which a reader reads out) and ` +
    `${measured.reduce((n, r) => n + (r.exposed ?? 0), 0)} control(s) and image(s) exposed to ` +
    `assistive technology. A menu that is closed and a dialog that is not open are not in ` +
    `the tree, so they are in no line above.`,
);

if (writing) {
  const file = join(OUT_DIR, 'a11y.json');
  await writeFile(file, JSON.stringify({ base: BASE, width: WIDTH, results }, null, 2));
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
