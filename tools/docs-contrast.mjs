/**
 * Contrast sweep for the documentation site: every page it is given, in both colour modes,
 * measured. Its own sweep (no session, no palette picker, static pages) beside
 * `tools/contrast.mjs`, sharing `tools/lib/contrast-measure.mjs` so a contrast has one
 * answer on both halves of the site.
 *
 * WCAG 2.1 contrast ratio over relative luminance: **4.5:1** for ordinary text, **3:1**
 * for large text (>= 24 px, or >= 18.66 px at 700+) and meaningful non-text. Every target
 * against the colour actually painted behind it, composited from the root down.
 *
 * Both modes on one page load: `data-theme` is set and read back after each measure, so a
 * mode nothing applied is never reported clean. The search panel, behind a click, is
 * opened by name. Not part of `pnpm test`: it needs a served build and a browser
 * (tools/README.md).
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
 * What the operating system pretends to ask for, not the page's mode: Expressive Code
 * states its colours for the dark default, under `prefers-color-scheme: light`, and for
 * `[data-theme='light']`, so the crossed cases need a second run with this flipped.
 */
const PREFERS = process.env.PREFERS === 'light' ? 'light' : 'dark';

/**
 * The pages, named rather than discovered: one page of each shape (the front page, prose,
 * code, tables, asides, French, the 404), since the rest repeats the same findings.
 * `ROUTES` replaces the list; paths keep their leading slash, which picks the locale.
 */
const PAGES = process.env.ROUTES
  ? process.env.ROUTES.split(',').map((p) => p.trim())
  : [
      // The front page, dressed by `verre.css` rather than Starlight.
      '/',
      // Prose, a card grid and the two pickers in the header.
      '/docs/introduction/',
      // Mostly code: five frames, one a long compose file.
      '/docs/install/docker-compose/',
      // Tables, and the tabbed blocks around them.
      '/docs/install/configuration/',
      // Asides, code and a table on one page.
      '/docs/getting-data-in/with-your-assistant/',
      // Asides and numbered steps.
      '/docs/help/getting-help/',
      // The same shape in the other language: a French page with two tables.
      '/fr/docs/install/configuration/',
      // What a wrong address lands on, drawn by the same layout.
      '/does-not-exist/',
    ];

const MODES = (process.env.MODES ?? 'dark,light').split(',').map((m) => m.trim());

/**
 * The application's palettes, for a page that carries one: the front page draws the
 * product's wealth card, painted by the `[data-skin]` blocks of `apps/web/src/index.css`.
 * Given from outside; elsewhere `data-skin` stays where the page put it.
 *
 *   SKINS=badlen,minimal,... ROUTES=/,/fr/ pnpm docs:contrast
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
 * Puts the document in one mode and waits for the paint. Written onto `documentElement`,
 * as the picker's handler does, so the sweep does not depend on the control's markup.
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

  // The front page holds what is below the first screen at `opacity: 0` until scrolled to
  // (`[data-reveal]`); unrevealed, 24 of its 369 targets were measured.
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
  // The control ships `disabled` until Pagefind has loaded, and a click before that opens
  // nothing and reports a clean closed dialog: wait for it to be enabled.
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
    // Wait for a result, not a duration; an empty panel is reported as such.
    await page
      .locator('dialog[open] .pagefind-ui__result')
      .first()
      .waitFor({ timeout: 15_000 })
      .catch(() => {});
    for (const mode of MODES) {
      // Starlight's panel carries no `[data-skin]` colour.
      const [theme] = await setMode(mode, null);
      if (theme !== mode) {
        row.modes[mode] = { unmeasured: `document is in ${theme}` };
        continue;
      }
      await page.evaluate(installMeasure);
      // Only inside the dialog: the page behind it has its own row.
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
// Text refused because nothing paints it, reported: a shrinking sweep shrinks here first.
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
