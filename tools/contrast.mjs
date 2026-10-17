/**
 * Contrast sweep: every page of a running Badlen, on all twenty-four palettes, measured.
 *
 * A contrast is arithmetic. It is computed, not discussed, and a value under the floor is
 * a fact about the product rather than an opinion about it. This walks the pages and
 * reports those facts.
 *
 * ## What it measures, and against what floor
 *
 * WCAG 2.1 contrast ratio, `(L1 + 0.05) / (L2 + 0.05)` over relative luminance:
 *
 *  - **4.5:1** for ordinary text;
 *  - **3:1** for large text (>= 24 px, or >= 18.66 px at weight 700+), and for the
 *    non-text things that carry meaning: the border of a field, the track of a switch,
 *    an icon standing alone with no label beside it.
 *
 * ## Why it composites, and does not read tokens two at a time
 *
 * The value that matters is the one a reader's eye receives, and it is rarely the value
 * of a token. `--brand` at 12 % over `--surface` is a third colour; a `color-mix`, a
 * translucent overlay and an ancestor's `opacity` each produce one too. So nothing here
 * pairs tokens: for every piece of text on screen it composites the actual painted stack
 * from the document root down (each background over the one behind it, each faded by the
 * opacities above it) and measures the rendered ink against that. And it does not read
 * those colours either, it paints them: Tailwind v4 hands back `oklab(…)` for anything
 * with an opacity, and a browser is the only thing that converts every space it accepts.
 *
 * The one thing it cannot composite is a background *image*: a gradient has no single
 * colour. There the composited colour under it is what stands, and the image's own colour
 * stops are measured too and reported under `AT RISK`, because whether a half-pixel dot of
 * paper texture sits behind a letter is a look at the screen and not a number.
 *
 * ## Why it changes palettes without reloading
 *
 * `ThemeProvider` writes `data-theme` and `data-skin` on `<html>` and nothing else; every
 * token is an attribute selector in `index.css`. So a palette change is two attributes,
 * the cascade recomputes, and one page load serves all twenty-four. Reloading instead
 * would be twenty-four times the queries, the seeding and the charts, for the same
 * numbers. The attributes are read back after each measure: if React had put its own
 * values back, every palette after the first would be a copy of the default reported
 * under another name, which is the failure mode this whole file exists to avoid.
 *
 * ## The states
 *
 * Rest is not the whole story: a defect can live in a selected state alone. `STATES`
 * picks what to measure. `rest` is the page as it sits; `hover` and
 * `focus` re-measure the interactive elements with `:hover` and `:focus-visible` forced
 * on, through CDP (`Emulation.forceCSSState` is not exposed, so this uses the protocol's
 * `CSS.forcePseudoStates`), which is the only way to read a hover colour without moving a
 * pointer forty times a page.
 *
 * ## What is behind a click: `OVERLAYS=1`
 *
 * Everything above measures a page nobody has touched, which leaves the dialogs, the
 * drawers and the menus unmeasured: they are not in the document until a control is
 * pressed. With `OVERLAYS=1` the run presses the controls of each route instead of
 * measuring it at rest, and measures the colours *inside* whatever opens on top, on the
 * same twenty-four palettes and against the same floors. The pressing is
 * `tools/lib/badlen-overlays.mjs`, shared with `dialogs.mjs` so that the two sweeps open
 * the same things the same way.
 *
 * One overlay is measured once: the same panel reached from two routes is the same panel,
 * and the palettes it is measured on do not depend on the page behind it.
 *
 * ## What is before a session: `SIGNED_OUT=1`
 *
 * Every run above starts by signing in, and a signed-in browser is sent away from
 * `/connexion` by the page itself. So the first screen an unknown reader sees, and the two
 * password screens beside it, are in no signed-in run at all on any palette: the sweep does
 * not skip them, it cannot reach them. With `SIGNED_OUT=1` there is no sign-in and no
 * link discovery, the redirect check is off (landing on the login form is the run working
 * rather than a dead session), and `PUBLIC_ROUTES` is what gets measured.
 *
 * It is a separate run and not an extra route because the two lists exclude each other: a
 * session reaches one or the other, never both.
 *
 * This is NOT part of `pnpm test`. It needs a live instance and a browser, and it takes
 * minutes. See tools/README.md.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  discoverRoutes,
  nextPainted,
  openRoute,
  routesFromEnv,
  signInOnce,
  PUBLIC_ROUTES,
  STATIC_ROUTES,
  waitForContent,
  waitForStillness,
} from './lib/badlen-page.mjs';
import { eachOverlay, openRouteForOverlays } from './lib/badlen-overlays.mjs';
// What runs inside the page to find the targets and read their colours. In a file of
// its own because `tools/docs-contrast.mjs` measures the documentation site with the same
// arithmetic and the same compositing, and a second copy of it would be a second answer
// to the question both sweeps exist to answer.
import { assertReadsPseudoGrounds, installMeasure } from './lib/contrast-measure.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The instance to measure. Always an address given from outside; never one in here. */
const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
/** Where the JSON report lands, when one is asked for. */
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'contrast-out');
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
/** How long a route gets to show real content before it is filed as unmeasured. */
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
/** Set ROUTES to measure a subset; it also turns link discovery off. */
const ROUTES_OVERRIDE = routesFromEnv(process.env.ROUTES);
/** The viewport. Wide by default: a narrow one hides the tables behind a card layout. */
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/** Set to measure what a click opens instead of the page at rest. See the header. */
const OVERLAYS = process.env.OVERLAYS === '1';
/**
 * Set to measure the screens that exist before a session: the sign-in page and the two
 * password screens beside it. See the header for why they need a mode of their own.
 */
const SIGNED_OUT = process.env.SIGNED_OUT === '1';
/** At most how long an overlay is given to appear, or to close. A ceiling, never a wait. */
const OPEN_WAIT = Number(process.env.OPEN_WAIT ?? 350);
/** Controls pressed on one route, at most. Both this and the name are `dialogs.mjs`'s. */
const MAX_CANDIDATES = Number(process.env.MAX_CANDIDATES ?? 80);

/**
 * The palettes, as `apps/web/src/theme/skins.ts` lists them. Written down rather than
 * imported because that file is TypeScript and this is a plain script; the run reads the
 * real list off the running build's stylesheets (see `shippedSkins`) and measures anything
 * this copy has missed, so the copy going stale costs a printed line and not a blind spot.
 */
const SKINS = [
  'tokyo-night',
  'badlen',
  'minimal',
  'catppuccin-mocha',
  'dracula',
  'nord',
  'rose-pine',
  'gruvbox',
  'solarized',
  'github',
  'ayu',
  'high-contrast',
];
const MODES = ['light', 'dark'];
const CHOSEN = process.env.SKINS ? process.env.SKINS.split(',').map((s) => s.trim()) : SKINS;
const unknownSkin = CHOSEN.find((s) => !SKINS.includes(s));
if (unknownSkin) {
  // Refused rather than dropped, for the reason given below `STATES`: a typo would
  // otherwise measure no palette at all and print a report that looks clean.
  console.error(`Unknown skin "${unknownSkin}". SKINS takes ${SKINS.join(', ')}.`);
  process.exit(2);
}
const PALETTES = CHOSEN.flatMap((skin) => MODES.map((mode) => ({ skin, mode })));

const ALL_STATES = ['rest', 'hover', 'focus'];
const STATES = process.env.STATES ? process.env.STATES.split(',') : ['rest'];
const unknownState = STATES.find((s) => !ALL_STATES.includes(s));
if (unknownState) {
  // Refused rather than ignored: a typo in `STATES` would otherwise print a report that
  // says nothing about the state it was asked for, and look exactly like a clean one.
  console.error(`Unknown state "${unknownState}". STATES takes ${ALL_STATES.join(', ')}.`);
  process.exit(2);
}

/* ---------------------------------------------------------- forcing a state, */

/**
 * Forces `:hover` or `:focus-visible` on every interactive element of the page at once,
 * through CDP.
 *
 * Playwright can hover one element, and a page holds a hundred; hovering each in turn is
 * a hundred round trips and a scroll that changes the layout under the measure. The
 * protocol sets the pseudo-state directly, on as many nodes as asked, and changes nothing
 * else about the page.
 */
async function forceState(client, state) {
  const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: false });
  const { nodeIds } = await client.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: 'a, button, input, select, textarea, [role="button"], [tabindex], summary, label',
  });
  // `rest` is the same call with an empty list, which is how a forced state is released.
  const forced =
    state === 'hover'
      ? ['hover']
      : state === 'focus'
        ? ['focus', 'focus-visible', 'focus-within']
        : [];
  for (const nodeId of nodeIds) {
    await client
      .send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: forced })
      .catch(() => {});
  }
  return nodeIds.length;
}

/* --------------------------------------------------------------- the sweep, */

/**
 * The palettes the running build actually ships, read off its own stylesheets.
 *
 * `index.css` is the one place a palette is described, and it describes each one as a
 * `[data-skin='<id>']` block of tokens. So the selectors in the loaded sheets are the
 * real list, and a palette added there is measured without touching this file. The list
 * above stays as the fallback for a build whose sheets cannot be read (a cross-origin
 * stylesheet throws on `cssRules`), and a difference between the two is printed rather
 * than swallowed: a skin measured by nobody is the one way this sweep can be quietly
 * incomplete.
 */
async function shippedSkins(page) {
  return page
    .evaluate(() => {
      const found = new Set();
      for (const sheet of document.styleSheets) {
        let rules;
        try {
          rules = sheet.cssRules;
        } catch {
          continue; // cross-origin sheet; the caller falls back to its own list
        }
        for (const rule of rules) {
          for (const match of (rule.selectorText ?? '').matchAll(
            /\[data-skin=['"]([^'"]+)['"]\]/g,
          )) {
            found.add(match[1]);
          }
        }
      }
      return [...found];
    })
    .catch(() => []);
}

async function measureRoute(page, client, route) {
  // The guard is off in the signed-out run, where the login form is the page we came for
  // and landing on it is the run working. Everywhere else it means the session died
  // mid-sweep.
  await openRoute(page, BASE, route, {
    guard: !SIGNED_OUT,
    refusing: 'measuring the login form under every route name',
  });
  const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
  if (!ready) return { route, unmeasured: why };
  await page.waitForLoadState('networkidle').catch(() => {});
  await waitForStillness(page);

  const rows = [];
  const notMeasurable = [];
  let targets = 0;
  let exempt = 0;
  let unseen = 0;
  let selfPainted = [];
  for (const state of STATES) {
    await forceState(client, state).catch(() => {});
    // Two painted frames, so the forced pseudo-state is in the cascade before anything
    // is read.
    if (state !== 'rest') await nextPainted(page);
    await page.evaluate(installMeasure);
    const collected = await page.evaluate(() => window.__contrast.collect());
    targets = collected.targets;
    exempt = collected.exempt;
    unseen = collected.unseen ?? 0;
    selfPainted = collected.selfPainted ?? [];
    const read = await measurePalettes(page, route, state);
    rows.push(...read.rows);
    notMeasurable.push(...read.unmeasurable);
    if (read.emptyOn) {
      return { route, unmeasured: `${targets} target(s) found, none measurable` };
    }
  }
  return { route, rows, notMeasurable, targets, exempt, unseen, selfPainted };
}

/**
 * Reads the targets `collect` has already found, once per palette.
 *
 * Split out of `measureRoute` because the overlay walk needs exactly the same twenty-four
 * readings of a set of targets it found another way, and the check that React has not put
 * its own palette back is the half of this that must not be written twice.
 */
async function measurePalettes(page, route, state) {
  const rows = [];
  const unmeasurable = [];
  for (const { skin, mode } of PALETTES) {
    await page.evaluate(
      ([s, m]) => {
        document.documentElement.setAttribute('data-skin', s);
        document.documentElement.setAttribute('data-theme', m);
      },
      [skin, mode],
    );
    // Two frames, so the cascade has recomputed before anything is read.
    await nextPainted(page);
    const stuck = await page.evaluate(
      ([s, m]) =>
        document.documentElement.getAttribute('data-skin') !== s ||
        document.documentElement.getAttribute('data-theme') !== m,
      [skin, mode],
    );
    if (stuck) {
      throw new Error(
        `the page put its own palette back on /${route} while measuring ${skin}/${mode}: ` +
          `every palette after the first would be a copy of the default under another name.`,
      );
    }
    const measure = await page.evaluate(() => window.__contrast.measure());
    for (const f of measure.findings) rows.push({ ...f, route, skin, mode, state });
    for (const u of measure.unmeasurable) unmeasurable.push({ ...u, route, skin, mode, state });
    if (!measure.measured) return { rows, unmeasurable, emptyOn: `${skin}/${mode}` };
  }
  return { rows, unmeasurable, emptyOn: null };
}

/* ------------------------------------------------- what a click opens on top, */

/**
 * How many routes may press the same control before it is left alone.
 *
 * `dialogs.mjs`'s number and its reason: the header and the sidebar are on all 54 routes,
 * so without it the sweep presses the same theme switch fifty-four times.
 */
const TRIES_PER_SIGNATURE = Number(process.env.TRIES_PER_SIGNATURE ?? 2);

/**
 * Presses the controls of one route and measures the colours of whatever opens on top.
 *
 * The panel is measured on the palette carousel exactly as a page is, with `scope` set to
 * it so that the six hundred rows behind it are not measured again under its name. It is
 * then closed the way `dialogs.mjs` closes one (Escape, then the control inside that says
 * it closes it), because the next candidate has to be pressed on a page in a known state.
 */
async function measureRouteOverlays(page, client, route, tried, seen) {
  const rows = [];
  const notMeasurable = [];
  const found = [];
  const selfPainted = [];
  let targets = 0;
  let exempt = 0;
  let unseen = 0;
  const tally = { clicks: 0, repeats: 0, unmeasured: null };
  const partial = () => ({ route, unmeasured: tally.unmeasured, rows, notMeasurable });

  const open = () =>
    openRouteForOverlays(page, BASE, route, {
      timeout: CONTENT_TIMEOUT,
      limit: MAX_CANDIDATES,
    });
  // The palette the app itself arrived on, read at the first panel and not before: every
  // panel is measured on the carousel of twenty-four and then handed back to this one, so
  // that the page the next press happens on is the page the app would have drawn.
  let home = null;

  const walk = eachOverlay(page, route, {
    open,
    tried,
    seen,
    tally,
    tries: TRIES_PER_SIGNATURE,
    limit: MAX_CANDIDATES,
    openWait: OPEN_WAIT,
    settleTimeout: CONTENT_TIMEOUT,
  });
  for await (const { overlay, candidate } of walk) {
    home ??= await page.evaluate(() => ({
      skin: document.documentElement.getAttribute('data-skin'),
      mode: document.documentElement.getAttribute('data-theme'),
    }));
    let inside = 0;
    for (const state of STATES) {
      await forceState(client, state).catch(() => {});
      if (state !== 'rest') await nextPainted(page);
      await page.evaluate(installMeasure);
      const collected = await page.evaluate(() => {
        window.__contrast.scope = window.__dlg.overlay;
        return window.__contrast.collect();
      });
      inside = collected.targets;
      targets += collected.targets;
      exempt += collected.exempt;
      unseen += collected.unseen ?? 0;
      for (const s of collected.selfPainted ?? []) selfPainted.push(s);
      const read = await measurePalettes(page, route, state);
      for (const r of read.rows) rows.push({ ...r, overlay: overlay.name || overlay.signature });
      for (const u of read.unmeasurable) {
        notMeasurable.push({ ...u, overlay: overlay.name || overlay.signature });
      }
    }
    await forceState(client, 'rest').catch(() => {});
    await page.evaluate((p) => {
      document.documentElement.setAttribute('data-skin', p.skin);
      document.documentElement.setAttribute('data-theme', p.mode);
    }, home);
    found.push({
      signature: overlay.signature,
      name: overlay.name,
      role: overlay.role,
      targets: inside,
      trigger: candidate.words,
    });
  }
  if (tally.unmeasured) return partial();

  return {
    route,
    rows,
    notMeasurable,
    targets,
    exempt,
    unseen,
    selfPainted,
    overlays: found,
    clicks: tally.clicks,
    repeats: tally.repeats,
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
let stopped = null;

try {
  const probe = await browser.newPage();
  await assertReadsPseudoGrounds(probe);
  await probe.close();

  // The signed-out run has no session to make, and making one would be the bug: a
  // signed-in browser is sent away from /connexion by the page itself.
  const session = SIGNED_OUT ? undefined : await signInOnce(browser, BASE);
  const context = await browser.newContext({
    storageState: session,
    viewport: { width: WIDTH, height: HEIGHT },
    locale: 'fr-FR',
  });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('CSS.enable');

  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  const shipped = await shippedSkins(page);
  const missed = shipped.filter((id) => !SKINS.includes(id));
  const gone = SKINS.filter((id) => shipped.length && !shipped.includes(id));
  if (missed.length) {
    // Not when `SKINS` names a subset: an explicit list is a choice, and quietly adding
    // to it would make a two-palette run print twenty-four.
    const measuring = process.env.SKINS ? 'not measured, SKINS names a subset' : 'measured anyway';
    console.log(`Palettes in the stylesheets and not in this file (${measuring}): ${missed}`);
    if (!process.env.SKINS) {
      PALETTES.push(...missed.flatMap((skin) => MODES.map((mode) => ({ skin, mode }))));
    }
  }
  if (gone.length) console.log(`Palettes in this file and not in the stylesheets: ${gone}`);

  let routes = ROUTES_OVERRIDE;
  if (!routes && SIGNED_OUT) {
    // Nothing to discover without a session: every page of the wealth section answers with
    // the sign-in form, and walking for them would report it three more times.
    routes = PUBLIC_ROUTES;
  } else if (!routes) {
    const discovered = await discoverRoutes(page, BASE, { timeout: CONTENT_TIMEOUT }).catch(
      () => [],
    );
    routes = [...STATIC_ROUTES, ...discovered];
    console.log(`${discovered.length} address(es) discovered in the wealth section:`);
    for (const route of discovered) console.log(`  /${route}`);
    if (!discovered.length) {
      console.log('  NONE: no category, no tab and no account is in this run.');
    }
  }
  console.log(
    `${routes.length} route(s) x ${PALETTES.length} palette(s) x ${STATES.length} state(s)\n`,
  );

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
    else if (OVERLAYS) {
      console.log(
        `: ${result.clicks} control(s) pressed, ${result.overlays.length} overlay(s) measured` +
          `${result.repeats ? `, ${result.repeats} already measured elsewhere` : ''}, ` +
          `${result.targets} target(s), ${result.rows.length} finding(s)`,
      );
    } else {
      console.log(
        `: ${result.targets} target(s), ${result.rows.length} finding(s)` +
          `${result.exempt ? `, ${result.exempt} exempt (inactive)` : ''}` +
          `${result.unseen ? `, ${result.unseen} clipped from sight` : ''}`,
      );
    }
  }
} catch (e) {
  stopped = e;
} finally {
  await browser.close();
}

/* ------------------------------------------------------------- the report, */

const rows = results.flatMap((r) => r.rows ?? []);
const unmeasurable = results.flatMap((r) => r.notMeasurable ?? []);
const unmeasured = results.filter((r) => r.unmeasured);

console.log('\n' + '='.repeat(78));
console.log(
  `CONTRAST SWEEP of ${BASE} at ${WIDTH}px, ${PALETTES.length} palettes` +
    `${OVERLAYS ? ', inside what a click opens' : ''}`,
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

if (unmeasured.length) {
  console.log('\nPAGES NEVER MEASURED, and their silence below means nothing\n');
  for (const r of unmeasured) console.log(`  /${r.route || 'dashboard'}: ${r.unmeasured}`);
}

/**
 * One component under the floor on nineteen palettes is one defect, not nineteen. Grouped
 * by what draws it, with the worst ratio it reaches and the palettes it reaches it on.
 */
const groups = new Map();
for (const row of rows) {
  const key = `${row.signature}|${row.kind}|${row.state}|${row.overlay ?? ''}`;
  if (!groups.has(key)) {
    groups.set(key, {
      key,
      signature: row.signature,
      kind: row.kind,
      state: row.state,
      overlay: row.overlay ?? null,
      floor: row.floor,
      worst: row,
      palettes: new Set(),
      routes: new Set(),
      n: 0,
    });
  }
  const g = groups.get(key);
  g.n += 1;
  g.palettes.add(`${row.skin}/${row.mode}`);
  g.routes.add(row.route || 'dashboard');
  if (row.ratio < g.worst.ratio) g.worst = row;
}
const ordered = [...groups.values()].sort((a, b) => a.worst.ratio - b.worst.ratio);

console.log(`\nUNDER THE FLOOR: ${ordered.length} component(s), ${rows.length} measurement(s)\n`);
for (const g of ordered) {
  const w = g.worst;
  console.log(
    `  ${w.ratio.toFixed(2)}:1 (floor ${g.floor}) ${g.signature} [${g.kind}${
      g.state === 'rest' ? '' : ', ' + g.state
    }]`,
  );
  console.log(
    `      ${w.fg} on ${w.bg}${w.fontSize ? `, ${w.fontSize}px/${w.fontWeight}` : ''}, ` +
      `worst on ${w.skin}/${w.mode}, « ${w.sample} »`,
  );
  console.log(
    `      ${g.palettes.size} palette(s): ${[...g.palettes].slice(0, 6).join(', ')}` +
      `${g.palettes.size > 6 ? ', …' : ''}`,
  );
  console.log(
    `      ${g.routes.size} route(s): ${[...g.routes].slice(0, 5).join(', ')}` +
      `${g.routes.size > 5 ? ', …' : ''}`,
  );
  if (g.overlay) console.log(`      inside: ${g.overlay}`);
}
if (!ordered.length) console.log('  nothing under the floor.');

if (unmeasurable.length) {
  const byWhy = new Map();
  for (const u of unmeasurable) {
    const key = `${u.signature}|${u.why}`;
    if (!byWhy.has(key)) byWhy.set(key, { ...u, n: 0 });
    byWhy.get(key).n += 1;
  }
  console.log(
    `\nAT RISK OVER A BACKGROUND IMAGE: ${byWhy.size} component(s) clearing the floor ` +
      `against their surface and not against a colour their own background image paints\n`,
  );
  for (const u of [...byWhy.values()].sort((a, b) => b.n - a.n).slice(0, 15)) {
    console.log(`  ${u.signature}: ${u.why}`);
    console.log(`      ${u.n} reading(s), « ${u.sample} »`);
  }
}

/**
 * The drawings whose colour is on their own marks, which is every chart in this app.
 *
 * Printed rather than dropped: an `<svg>` whose shapes carry their own `fill` is not a
 * clean `<svg>`, it is one nobody measured. Its marks are the `--c-*` hues, and whether a
 * series line clears 3:1 against the card behind it is a question about twelve palettes at
 * once, so it belongs in the open questions and not in a silence.
 */
const selfPainted = new Map();
for (const r of results) {
  for (const s of r.selfPainted ?? []) {
    const key = `${s.signature}|${s.sample}`;
    if (!selfPainted.has(key)) selfPainted.set(key, { ...s, routes: new Set() });
    selfPainted.get(key).routes.add(r.route || 'dashboard');
  }
}
if (selfPainted.size) {
  const drawings = [...selfPainted.values()];
  const total = drawings.reduce((n, d) => n + d.routes.size, 0);
  console.log(
    `\nNOT MEASURED, THEIR MARKS CARRY THEIR OWN COLOUR: ${total} drawing(s) whose ` +
      `<svg> paints nothing itself\n`,
  );
  for (const d of drawings.sort((a, b) => b.routes.size - a.routes.size).slice(0, 10)) {
    console.log(
      `  ${d.sample}: ${d.routes.size} route(s): ${[...d.routes].slice(0, 5).join(', ')}` +
        `${d.routes.size > 5 ? ', …' : ''}`,
    );
  }
}

/**
 * Every panel this run opened, so a reader can see what it never reached.
 *
 * The same list `dialogs.mjs` prints, for the same reason: an overlay behind a link, a
 * drag, a hover or a second click is opened by neither sweep, and a silence about it must
 * not read like a clean measure of it.
 */
if (OVERLAYS) {
  const panels = results.flatMap((r) =>
    (r.overlays ?? []).map((o) => ({ ...o, route: r.route || 'dashboard' })),
  );
  console.log(
    `\nEVERY OVERLAY THIS RUN MEASURED: ${panels.length}, on ${PALETTES.length} palettes each\n`,
  );
  for (const o of panels) {
    console.log(
      `  ${o.name || '(unnamed)'} — ${o.signature.split('|')[0]}, role ${o.role ?? 'none'}, ` +
        `${o.targets} target(s), opened from /${o.route} by « ${o.trigger} »`,
    );
  }
  if (!panels.length) {
    console.log('  none, which is a fact about this run before it is one about the app.');
  }
}

const measuredRoutes = results.filter((r) => !r.unmeasured);
console.log(
  `\n${measuredRoutes.length} route(s) measured, ` +
    `${measuredRoutes.reduce((n, r) => n + (r.targets ?? 0), 0)} target(s) found on their ` +
    `last pass, ${measuredRoutes.reduce((n, r) => n + (r.exempt ?? 0), 0)} skipped as parts ` +
    `of an inactive component (WCAG exempts those) and ` +
    `${measuredRoutes.reduce((n, r) => n + (r.unseen ?? 0), 0)} skipped as text clipped out ` +
    `of sight for a screen reader (no eye receives it, so it has no ratio to clear).`,
);

if (writing) {
  const file = join(OUT_DIR, OVERLAYS ? 'contrast-overlays.json' : 'contrast.json');
  await writeFile(file, JSON.stringify({ base: BASE, width: WIDTH, rows, unmeasured }, null, 2));
  console.log(`Rows written to ${file}`);
}

if (stopped) {
  console.error(`\nSTOPPED: ${stopped.message}`);
  process.exitCode = 1;
}
