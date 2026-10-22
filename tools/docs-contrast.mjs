/**
 * Contrast sweep for the documentation site: every page it is given, in both colour modes,
 * measured.
 *
 * The application has `tools/contrast.mjs`, which signs in, walks the routes of `App.tsx`
 * and reads them on twenty-four palettes. The documentation site is a different thing on
 * the same domain -- no session, no palette picker, 110 static pages and two modes -- so it
 * gets a sweep of its own rather than a flag on that one. What the two share is the part
 * that has to be identical: `tools/lib/contrast-measure.mjs`, the arithmetic and the
 * compositing. A contrast is the same question on both halves of the site, and it has to
 * have the same answer.
 *
 * ## What it measures, and against what floor
 *
 * WCAG 2.1 contrast ratio, `(L1 + 0.05) / (L2 + 0.05)` over relative luminance:
 *
 *  - **4.5:1** for ordinary text;
 *  - **3:1** for large text (>= 24 px, or >= 18.66 px at weight 700+), and for the
 *    non-text things that carry meaning.
 *
 * Nothing is paired token against token. Every target is measured against the colour
 * actually painted behind it, composited from the document root down, which is the only
 * way to read a `color-mix` wash or a translucent header honestly.
 *
 * ## The two modes, and why the page is reloaded between them
 *
 * `ThemeProvider` writes `data-theme` on the document before the first paint, and every
 * colour in `styles/starlight.css` hangs off that attribute. So a mode change is one
 * attribute and the cascade recomputes -- except for the code blocks, which Expressive
 * Code renders as two sets of inline custom properties selected by `[data-theme]`, and
 * except for whatever the page's own scripts wrote. The attribute is set and the colours
 * are read back in place, with no reload: one page load serves both modes, and the
 * attribute is checked after each measure so a mode nothing applied cannot be reported as
 * a clean one.
 *
 * ## What it cannot reach
 *
 * The search panel, which only exists once a reader has pressed the control, and anything
 * else behind a click. `OVERLAYS=1` on the application's sweep is what covers that case
 * there; here the one overlay worth the machinery is the search, and it is opened by name.
 *
 * This is NOT part of `pnpm test`. It needs a built site being served, and a browser. See
 * tools/README.md.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './lib/badlen-page.mjs';
import { assertReadsPseudoGrounds, installMeasure } from './lib/contrast-measure.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The site to measure. Always an address given from outside; never one in here. */
const BASE = (process.env.BASE ?? 'http://localhost:4321').replace(/\/$/, '');
/** Where the JSON report lands. */
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'docs-contrast-out');
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
/** The viewport. Wide enough that the sidebar and the table of contents are both drawn. */
const WIDTH = Number(process.env.WIDTH ?? 1280);
const HEIGHT = Number(process.env.HEIGHT ?? 900);
/** `1` presses the search control on the first page and measures what opens. */
const SEARCH = process.env.SEARCH !== '0';
/**
 * What the operating system is pretending to ask for, which is not the same thing as the
 * mode the page is in.
 *
 * Expressive Code states its code-frame colours three times -- once for the dark default,
 * once inside `@media (prefers-color-scheme: light)`, and once for `[data-theme='light']`
 * -- so the two crossed cases, a reader on a light system who chose night and the reverse,
 * are the ones a single run never sees. Run it twice with this set each way to measure
 * both.
 */
const PREFERS = process.env.PREFERS === 'light' ? 'light' : 'dark';

/**
 * The pages, named rather than discovered.
 *
 * A documentation site is 110 pages of the same six shapes, and measuring all of them
 * would be the same twelve findings a hundred times over. What is named here is one page
 * of each shape the brief asks for -- the page it opens on, a page that is mostly code, a
 * page with a table, a page of asides, a French page, and the page a wrong address lands
 * on -- plus
 * the two sides of the site that are not a content page at all.
 *
 * `ROUTES` replaces the list. Paths are written whole, leading slash included, because
 * this site serves two locales under two prefixes and a path without its slash is a
 * different page rather than a typo.
 */
const PAGES = process.env.ROUTES
  ? process.env.ROUTES.split(',').map((p) => p.trim())
  : [
      // The front page, which is the one page of this half dressed by `verre.css` rather
      // than by Starlight: its own type, its own card, and the room. Measured by no
      // default run until 2026-10-14, which is how the room reached it unmeasured.
      '/',
      // The page the documentation opens on: prose, a card grid and the two pickers in
      // the header.
      '/docs/introduction/',
      // The page that is mostly code: five frames, one of them a long compose file.
      '/docs/install/docker-compose/',
      // Tables, and the tabbed blocks around them.
      '/docs/install/configuration/',
      // Asides, code and a table on one page.
      '/docs/automation/mcp-server/',
      // Asides and numbered steps.
      '/docs/help/getting-help/',
      // The same shape in the other language: a French page with two tables.
      '/fr/docs/install/configuration/',
      // What a wrong address lands on. It is a content page like any other and is drawn
      // by the same layout, which is exactly why it is worth measuring once.
      '/does-not-exist/',
    ];

const MODES = (process.env.MODES ?? 'dark,light').split(',').map((m) => m.trim());

/**
 * The application's palettes, when a page of this site carries one.
 *
 * The documentation is dressed in `src/styles/tokens.css` and has one palette per mode, so
 * the default is to leave `data-skin` where the page put it. The front page is the
 * exception: since it draws the product's own wealth card in the first screen, that card is
 * painted by the twelve `[data-skin]` blocks of `apps/web/src/index.css`, and a palette
 * nobody measured is the one way an unreadable panel ships.
 *
 *   SKINS=badlen,minimal,... ROUTES=/,/fr/ pnpm docs:contrast
 *
 * `tools/contrast.mjs` reads the list off the running build's own stylesheets; here the
 * list is given from outside, because this sweep has no reason to know the application
 * exists on any other page.
 */
const SKINS = process.env.SKINS ? process.env.SKINS.split(',').map((s) => s.trim()) : [null];

/* --------------------------------------------------------------- the sweep, */

const browser = await chromium.launch({
  executablePath: CHROMIUM_PATH,
  args: ['--force-color-profile=srgb'],
});
const context = await browser.newContext({
  viewport: { width: WIDTH, height: HEIGHT },
  colorScheme: PREFERS,
  deviceScaleFactor: 1,
});
const page = await context.newPage();
await assertReadsPseudoGrounds(page);

/**
 * Puts the document in one mode and waits for the paint that follows.
 *
 * Written straight onto `documentElement` rather than through the picker: the picker is a
 * `<select>` whose change handler does exactly this, and driving it would make the sweep
 * depend on a control's markup to measure a colour. The attribute is read back by the
 * caller.
 */
async function setMode(mode, skin) {
  await page.evaluate(
    ([m, s]) => {
      document.documentElement.dataset.theme = m;
      document.documentElement.style.colorScheme = m;
      if (s) document.documentElement.dataset.skin = s;
    },
    [mode, skin],
  );
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  return page.evaluate(() => [
    document.documentElement.dataset.theme,
    document.documentElement.dataset.skin,
  ]);
}

const results = [];

for (const path of PAGES) {
  const url = `${BASE}${path}`;
  const row = { path, modes: {} };
  const response = await page.goto(url, { waitUntil: 'networkidle' }).catch(() => null);
  row.status = response ? response.status() : null;
  if (!response) {
    row.unmeasured = 'no response';
    results.push(row);
    continue;
  }

  // The front page keeps everything below the first screen at `opacity: 0` until a reader
  // scrolls to it (`verre.css`, `[data-js] [data-reveal]`), and a target at zero opacity is
  // refused. A sweep that never scrolls therefore measured 24 of this page's 369 targets and
  // called it clean. There is no `[data-reveal]` on any documentation page, so this is a
  // no-op on the other 118.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-reveal]')) el.classList.add('is-in');
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

  for (const skin of SKINS) {
    for (const mode of MODES) {
      const key = skin ? `${skin}/${mode}` : mode;
      const [theme, applied] = await setMode(mode, skin);
      if (theme !== mode || (skin && applied !== skin)) {
        row.modes[key] = { unmeasured: `document is in ${applied ?? '-'}/${theme}` };
        continue;
      }
      await page.evaluate(installMeasure);
      const collected = await page.evaluate(() => window.__contrast.collect());
      const measure = await page.evaluate(() => window.__contrast.measure());
      row.modes[key] = { ...collected, ...measure };
    }
  }
  results.push(row);
}

/* ------------------------------------------------- and the search panel, */

if (SEARCH) {
  const row = { path: `${PAGES[0]} [search open]`, modes: {} };
  await page.goto(`${BASE}${PAGES[0]}`, { waitUntil: 'networkidle' }).catch(() => {});
  // The control is a `<button data-open-modal>` and it ships `disabled`: Starlight enables
  // it once the Pagefind bundle has loaded. Clicking before that does nothing at all and
  // leaves a run reporting three clean targets, which is what a closed dialog has --
  // so the wait is for the button to become enabled, not for the click to not throw.
  const control = page.locator('button[data-open-modal]').first();
  const opened = await control
    .waitFor({ state: 'visible', timeout: 10_000 })
    .then(() => control.click({ timeout: 5_000 }))
    .then(() => page.locator('dialog[open]').waitFor({ timeout: 5_000 }))
    .then(() => true)
    .catch(() => false);
  if (!opened) {
    row.unmeasured = 'the search control did not open';
  } else {
    await page
      .locator('dialog[open] input[type="text"]')
      .first()
      .fill('backup')
      .catch(() => {});
    // Pagefind fetches its index and renders asynchronously; the results are what is
    // worth measuring, so the run waits for one rather than for a duration. A search that
    // finds nothing is a measure of an empty panel, so the count is reported either way.
    await page
      .locator('dialog[open] .pagefind-ui__result')
      .first()
      .waitFor({ timeout: 15_000 })
      .catch(() => {});
    for (const mode of MODES) {
      // The search panel is Starlight's and carries no `[data-skin]` colour, so the
      // palettes above have nothing to say about it.
      const [theme] = await setMode(mode, null);
      if (theme !== mode) {
        row.modes[mode] = { unmeasured: `document is in ${theme}` };
        continue;
      }
      await page.evaluate(installMeasure);
      // Only what is inside the open dialog: the page behind it is measured by its own
      // row above, and measuring it twice would double every finding it has.
      const collected = await page.evaluate(() => {
        window.__contrast.scope = document.querySelector('dialog[open]');
        return window.__contrast.collect();
      });
      const measure = await page.evaluate(() => window.__contrast.measure());
      row.modes[mode] = { ...collected, ...measure };
    }
  }
  results.push(row);
}

await browser.close();

/* -------------------------------------------------------------- the report, */

let failures = 0;
let measured = 0;
// Text the sweep found and refused because nothing paints it. Reported rather than dropped:
// a count of what was measured says nothing on its own, and a sweep that shrinks from 369
// targets to 24 shrinks in this column first.
let unpainted = 0;
const lines = [];
for (const row of results) {
  if (row.unmeasured) {
    lines.push(`\n${row.path}  --  UNMEASURED: ${row.unmeasured}`);
    continue;
  }
  const parts = [];
  for (const [mode, m] of Object.entries(row.modes)) {
    if (m.unmeasured) {
      parts.push(`${mode}: UNMEASURED (${m.unmeasured})`);
      continue;
    }
    measured += m.measured;
    failures += m.findings.length;
    unpainted += m.invisible ?? 0;
    parts.push(
      `${mode}: ${m.measured} measured` +
        (m.invisible ? `, ${m.invisible} unpainted` : '') +
        `, ${m.findings.length} under floor`,
    );
  }
  lines.push(`\n${row.path}${row.status ? ` [${row.status}]` : ''}  --  ${parts.join('   |   ')}`);
  for (const [mode, m] of Object.entries(row.modes)) {
    for (const f of m.findings ?? []) {
      lines.push(
        `   ${mode}  ${String(f.ratio).padStart(5)}:1 < ${f.floor}  ${f.fg} on ${f.bg}  ` +
          `${f.signature}  "${f.sample}"`,
      );
    }
    for (const u of m.unmeasurable ?? []) {
      lines.push(`   ${mode}  AT RISK  ${u.signature}  "${u.sample}"  ${u.why}`);
    }
  }
}

console.log(lines.join('\n'));
console.log(
  `\n${measured} targets measured across ${results.length} pages and ${MODES.length} modes, ` +
    `${unpainted} left unpainted. ${failures} under the floor.`,
);

await mkdir(OUT_DIR, { recursive: true });
await writeFile(
  join(OUT_DIR, 'docs-contrast.json'),
  JSON.stringify({ base: BASE, width: WIDTH, prefers: PREFERS, modes: MODES, results }, null, 2),
);
console.log(`Report: ${join(OUT_DIR, 'docs-contrast.json')}`);

process.exit(failures > 0 ? 1 : 0);
