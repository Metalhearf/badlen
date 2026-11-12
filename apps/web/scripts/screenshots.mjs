/**
 * Retakes the README screenshots from the demonstration account, in English.
 *
 * Why this is a script rather than a browser driven by hand: the app self-hosts
 * its typefaces (IBM Plex Sans for text and figures, JetBrains Mono for codes and
 * small labels). A capture whose browser does not get those woff2 files
 * silently falls through the rest of the stack in --font-sans and --font-mono,
 * and because a @font-face whose src fails is *not* replaced by a same-named
 * local font, the fallback is a stranger: `system-ui` for the text, and for the
 * figures the fontconfig `monospace` default, Nimbus Mono PS on a stock Arch
 * box. Every shot below therefore loads the faces, waits for
 * `document.fonts`, and then asserts through CDP that the glyphs on screen
 * really came from the downloaded files. A capture that cannot prove it fails
 * instead of writing a wrong-looking PNG.
 *
 * The assertion, not the wait, is what makes this durable: whichever way the
 * fonts go missing (a browser that blocks web fonts, an offline capture, a
 * stale service worker, a build that moved the assets), it fails loudly. The
 * waiting is there so the assertion is not merely testing a race.
 *
 * Usage, against a dev stack seeded with DEMO_SEED_ENABLED=true:
 *
 *   pnpm --filter @badlen/web screenshots                 # the six the README shows
 *   pnpm --filter @badlen/web screenshots dashboard       # one or more by name
 *
 * Environment:
 *   WEB_URL        web dev server, default http://localhost:5173
 *   CHROMIUM_PATH  browser binary, default /usr/bin/chromium (as the e2e suite)
 *   OUT_DIR        output directory, default docs/screenshots
 *   FORMAT         webp (default) or png, to keep the raw capture
 *   KEEP_WORK      directory for the intermediate captures a composite is built
 *                  from. It survives the run and shots already in it are reused,
 *                  so a composite's layout can be reworked without driving the
 *                  browser through 24 pages again. Defaults to a temp directory.
 */
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../..');

const WEB_URL = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const CHROMIUM = process.env.CHROMIUM_PATH ?? '/usr/bin/chromium';
const OUT_DIR = process.env.OUT_DIR ?? join(REPO, 'docs/screenshots');
const FORMAT = process.env.FORMAT ?? 'webp';

/** Page shots share one viewport, at a device scale factor of 2. */
const VIEWPORT = { width: 1280, height: 820 };
const SCALE = 2;
/** Phone shots, the pair that makes up the mobile composite. */
const PHONE = { width: 414, height: 896 };

/**
 * The faces the interface actually asks for (index.css: --font-sans,
 * --font-figures and --font-mono, at three weights each). `document.fonts.check`
 * has to answer true for every one of them before a shot is taken.
 */
const FACES = [
  '400 16px "IBM Plex Sans"',
  '500 16px "IBM Plex Sans"',
  '600 16px "IBM Plex Sans"',
  '400 16px "Plex Figures"',
  '500 16px "Plex Figures"',
  '600 16px "Plex Figures"',
  '400 16px "JetBrains Mono"',
  '500 16px "JetBrains Mono"',
  '600 16px "JetBrains Mono"',
];

/**
 * The families the page is set in, checked against what the engine actually
 * rendered. `css` is the name index.css asks for when it differs from the face's own.
 */
const RENDER_CHECKS = [
  { family: 'IBM Plex Sans', probe: 'sans' },
  { family: 'IBM Plex Sans', css: 'Plex Figures', probe: 'figures' },
];

const LOCAL_STORAGE = {
  'badlen:pref:lang': '"en"',
  // The palette the application serves by default (DEFAULT_SKIN in theme/skins.ts).
  'badlen-skin': 'tokyo-night',
  'badlen-theme-mode': 'dark',
  'badlen-sidebar': 'expanded',
  // The first-run card covers the top of every page, so dismiss it up front rather
  // than clicking it away per shot.
  'badlen:onboarding:dismissed': 'true',
};

/**
 * What the seeded preferences have to produce on the page, asserted rather than stated.
 *
 * No second write of them on the account, over `PATCH /auth/me/preferences`: it would
 * outlive the run on the shared demonstration account. It is not needed either: the store
 * adopts only the keys the server actually holds, so a cached choice survives an account
 * that has never stated one (`adoptServerPreferences` in lib/preferences.ts).
 *
 * What is left is the guarantee that mattered, kept the way the fonts are kept: rather
 * than state the language and the palette twice and hope, ask the page which ones it is
 * drawing. A set that came out in the wrong language or the wrong palette fails here
 * instead of being committed.
 */
async function assertPreferences(page, storage) {
  const applied = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    theme: document.documentElement.getAttribute('data-theme'),
    skin: document.documentElement.getAttribute('data-skin'),
  }));
  const wanted = {
    lang: JSON.parse(storage['badlen:pref:lang']),
    theme: storage['badlen-theme-mode'],
    skin: storage['badlen-skin'],
  };
  for (const [key, value] of Object.entries(wanted)) {
    if (applied[key] !== value) {
      throw new Error(`preferences: the page is in ${key}=${applied[key]}, not ${value}`);
    }
  }
}

/** Themes, in the order the settings picker lists them. */
const SKINS = [
  ['tokyo-night', 'Tokyo Night'],
  ['badlen', 'Badlen'],
  ['minimal', 'Minimal'],
  ['catppuccin-mocha', 'Catppuccin'],
  ['dracula', 'Dracula'],
  ['nord', 'Nord'],
  ['rose-pine', 'Rosé Pine'],
  ['gruvbox', 'Gruvbox'],
  ['solarized', 'Solarized'],
  ['github', 'GitHub'],
  ['ayu', 'Ayu'],
  ['high-contrast', 'High Contrast'],
];

/**
 * Puts the view back at rest after a `prepare` moved through it. A click leaves the
 * pointer where it landed and a scroll leaves it over whatever slid under it, so the
 * row or the link below it stays lit in the capture: a hover state photographed as
 * though it were the page's resting one. Parking the pointer in the corner of the
 * shell puts every hover out, and the pause lets the transition that draws them
 * finish before the shot is taken.
 */
async function rest(page) {
  // Past the bottom right corner rather than in one of them: a corner is still inside
  // the shell, and the top left one hovers the sidebar, which answers by drawing the
  // button that collapses it. Outside the viewport nothing is under the pointer at all.
  const { width, height } = page.viewportSize() ?? VIEWPORT;
  await page.mouse.move(width + 40, height + 40);
  await page.waitForTimeout(400);
}

/**
 * The single page shots. `prepare` puts the view in the state the README caption
 * describes (a tab, an expanded card, an answered quiz); everything else is the
 * page as it loads.
 */
const PAGE_SHOTS = [
  { name: 'dashboard', route: '/' },
  // The shot names are the README's image filenames and stay put; the addresses
  // under them moved when the three wealth entries became one, at /patrimoine.
  { name: 'wealth', route: '/patrimoine' },
  {
    name: 'account',
    // One account inside a category: its sheet is where the lines, the latent tax and
    // the cash of an envelope live now. The id is minted by the seed and differs
    // between two instances, so the sheet is reached by clicking the first row of a
    // category rather than by an address that would only hold on one database.
    route: '/investissement',
    prepare: async (page) => {
      await page.locator('a[href*="/compte/"]').first().click();
      await page.waitForURL(/\/compte\//, { timeout: 30_000 });
      await rest(page);
    },
  },
  // Every line the reader holds, whichever account holds it: the tab that took over
  // from /positions when that page went.
  { name: 'positions', route: '/lignes' },
  { name: 'performance', route: '/performance' },
  { name: 'evolution', route: '/evolution' },
  { name: 'budget', route: '/budget' },
  // The first property comes expanded, which is the sheet the caption promises
  // (amortization, equity, repayment). Clicking another one scrolls the page.
  { name: 'real-estate', route: '/immobilier' },
  { name: 'projections', route: '/projections' },
  {
    name: 'milestones',
    // The milestone rail is the bottom card of the same page, so this shot is that
    // page scrolled to it rather than a second address.
    route: '/projections',
    prepare: async (page) => {
      const card = page.getByRole('heading', { name: 'Milestones' });
      await card.evaluate((node) => {
        const top = node.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: Math.max(0, top - 120), behavior: 'instant' });
      });
      await rest(page);
    },
  },
  { name: 'fees', route: '/frais' },
  { name: 'add-hub', route: '/ajouter' },
  // The ledger of operations, at the tab that holds it now: /transactions was a page
  // of its own and is not an address any more.
  { name: 'transactions', route: '/operations' },
  // /categories is a redirect: its donut is on the dashboard, and the tree and the
  // rules that are left of it are a settings tab, which is the address to shoot.
  { name: 'categories', route: '/reglages/categories' },
  { name: 'tools', route: '/outils/interets-composes' },
  // Settings deep-links its tabs, so the theme and appearance panel is a route.
  { name: 'preferences', route: '/reglages/apparence' },
  { name: 'progression', route: '/progression' },
  { name: 'course', route: '/apprendre' },
  {
    name: 'course-reader',
    route: '/apprendre/cours/arithmetique-du-long-terme/interets-composes',
    // The question is worth showing answered, right answer and explanation out. Seeded in
    // the store the reader itself writes to (question id, then the option picked, here
    // the `answer` of that lesson's question in locales/en/course.json) rather than
    // clicked: a click races with the pull of server-side progress on load and loses.
    storage: {
      'badlen:course:lessons': JSON.stringify({
        done: [],
        answers: { 'interets-composes#0': 2 },
        reviews: {},
      }),
    },
  },
];

/** Set through KEEP_WORK: intermediate captures are kept here and reused. */
const REUSE = process.env.KEEP_WORK ?? null;

const argv = process.argv.slice(2);
const wanted = argv.filter((a) => !a.startsWith('-'));

/**
 * What a run with no arguments takes: the shots the README actually shows.
 *
 * It used to be every shot in this file, which is how `docs/screenshots/` came to hold
 * seventeen pictures nothing cited, re-shot and re-committed on every run. Showing the
 * rest of the application is the documentation site's job now, in both languages, from
 * `tools/showcase.mjs`; what this directory holds is the README's set.
 *
 * Nothing is unreachable: every shot below is still taken when it is named, so
 * `pnpm --filter @badlen/web screenshots theme-gallery` writes that one as before.
 */
const README_SET = ['dashboard', 'wealth', 'performance', 'budget', 'course', 'theme-slices'];
const want = (name) => (wanted.length === 0 ? README_SET.includes(name) : wanted.includes(name));

/* ------------------------------------------------------------------ fonts, */

/** Asks for every face by hand, then waits for the whole set to settle. */
async function loadFonts(page) {
  await page.evaluate(async (faces) => {
    // A sample with the glyphs that matter: euro sign, digits, separators.
    await Promise.all(faces.map((face) => document.fonts.load(face, '€0123456789.,%')));
    await document.fonts.ready;
  }, FACES);
}

/**
 * Fails unless the intended faces are loaded *and* the glyphs on screen come
 * from them. `isCustomFont` is the decisive bit: it is false for anything
 * fontconfig substituted, which is precisely the failure this guards against.
 */
async function assertFonts(page, label) {
  const missing = await page.evaluate(
    (faces) => faces.filter((face) => !document.fonts.check(face)),
    FACES,
  );
  if (missing.length) {
    throw new Error(`${label}: these faces never loaded: ${missing.join(', ')}`);
  }

  // Rather than guess which tags are set in which family, let the page point at
  // one painted element per family: text that is on screen right now, whose
  // computed font-family asks for that family. Marked with an attribute so the
  // protocol can address it, unmarked again straight after.
  const probes = await page.evaluate((checks) => {
    const found = {};
    const seen = new Set();
    for (const element of document.querySelectorAll('body *')) {
      const text = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent.trim())
        .join('');
      if (!text || seen.has(element)) continue;
      const box = element.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) continue;
      const wanted = getComputedStyle(element).fontFamily;
      for (const { family, css, probe } of checks) {
        if (found[probe] || !wanted.startsWith(`"${css ?? family}"`)) continue;
        element.setAttribute('data-font-probe', probe);
        found[probe] = text.slice(0, 40);
        seen.add(element);
      }
    }
    return found;
  }, RENDER_CHECKS);

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    for (const { family, probe } of RENDER_CHECKS) {
      if (!probes[probe]) {
        // No figure on a page is normal (the add hub has none); no text is not.
        if (probe === 'sans') throw new Error(`${label}: found no ${family} text to check`);
        continue;
      }
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: `[data-font-probe="${probe}"]`,
      });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      const used = fonts.filter((font) => font.glyphCount > 0);
      // The face carrying most of the glyphs is the one the text is set in; a
      // handful of glyphs elsewhere is the emoji font picking up an icon, which
      // is what a normal browser does too.
      const main = used.length && used.reduce((a, b) => (b.glyphCount > a.glyphCount ? b : a));
      if (!main || !main.isCustomFont || !main.familyName.startsWith(family)) {
        throw new Error(
          `${label}: "${probes[probe]}" rendered in ${main ? main.familyName : 'nothing'} ` +
            `(downloaded: ${main ? main.isCustomFont : false}) ` +
            `instead of the self-hosted ${family}`,
        );
      }
    }
  } finally {
    await cdp.detach();
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('[data-font-probe]')) {
        el.removeAttribute('data-font-probe');
      }
    });
  }
}

/**
 * Font requests that never arrived are the other half of the same failure: a
 * moved file or a path the browser cannot reach shows up here rather than as a
 * wrong-looking figure. Requests the browser cancels itself are not that: a
 * navigation aborts whatever is in flight and the face is asked for again on the
 * next page, so aborts are noise and only real errors count.
 */
function watchFontRequests(page, failures) {
  const isFont = (url) => /\.woff2?(\?|$)/.test(url);
  page.on('requestfailed', (request) => {
    const error = request.failure()?.errorText ?? 'unknown';
    if (isFont(request.url()) && !error.includes('ERR_ABORTED')) {
      failures.push(`${request.url()} (${error})`);
    }
  });
  page.on('response', (response) => {
    if (isFont(response.url()) && response.status() >= 400) {
      failures.push(`${response.url()} (HTTP ${response.status()})`);
    }
  });
}

/* -------------------------------------------------------------- the shots, */

async function newPage(context) {
  const page = await context.newPage();
  const fontFailures = [];
  watchFontRequests(page, fontFailures);
  page.fontFailures = fontFailures;
  return page;
}

/** Signs in as the seeded demo visitor, with the preferences the set was taken with. */
async function signIn(page, overrides = {}) {
  const prefs = { ...LOCAL_STORAGE, ...overrides };
  // Every page of a run shares one browser context, so the session of the page before
  // this one is still in its cookies: cleared, so each page signs in afresh.
  await page.context().clearCookies();
  await page.goto(`${WEB_URL}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((entries) => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, prefs);
  const signedIn = await page.request.post(`${WEB_URL}/api/auth/demo`);
  if (!signedIn.ok()) throw new Error(`POST /api/auth/demo answered ${signedIn.status()}`);
  await page.goto(`${WEB_URL}/`, { waitUntil: 'domcontentloaded' });
  // Attached, not visible: on a phone viewport the navigation lives in a closed drawer.
  await page.waitForSelector('nav a', { state: 'attached', timeout: 30_000 });
  await assertPreferences(page, prefs);
}

/** Navigates, settles the view, proves the fonts, then shoots. */
async function shoot(page, { route, prepare, storage, name }, file) {
  // Only the intermediate captures a composite is built from are reused. A test on
  // REUSE alone would be wrong: a page shot is written straight to OUT_DIR, so setting
  // KEEP_WORK to rework a composite would quietly keep every committed page shot as it
  // is, and the run would report twenty names while retaking two of them.
  if (REUSE && file.startsWith(`${REUSE}/`) && existsSync(file)) {
    console.log(`  reusing ${file}`);
    return file;
  }
  if (storage) {
    await page.evaluate((entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, storage);
  }
  await page.goto(`${WEB_URL}${route}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('nav a', { state: 'attached', timeout: 30_000 });
  await loadFonts(page);
  if (prepare) await prepare(page);
  // Charts animate in; the network settles well before this.
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1200);
  await loadFonts(page);
  await assertFonts(page, name);
  if (page.fontFailures.length) {
    throw new Error(`${name}: font requests failed: ${page.fontFailures.join(', ')}`);
  }
  // Through the protocol rather than `page.screenshot()`, which captures beyond the
  // viewport: that renders the document from its own origin, so a `prepare` that scrolled
  // is undone in the image and every sticky element is drawn where it sits at the top of
  // the page. The clip is in the page's own coordinates, and `scale` is the density,
  // which the protocol does not take from the emulated viewport.
  const { x, y } = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  const cdp = await page.context().newCDPSession(page);
  try {
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
      clip: { x, y, ...(page.viewportSize() ?? VIEWPORT), scale: SCALE },
    });
    await writeFile(file, Buffer.from(data, 'base64'));
  } finally {
    await cdp.detach();
  }
  return file;
}

/* ---------------------------------------------------------- compositions, */

/**
 * Serves a composition page plus the shots it assembles and the app's own woff2
 * files, so a composite is laid out by the same engine, in the same typefaces,
 * as the interface it shows. Everything is local; the port is ephemeral.
 */
async function serve(dir) {
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
  };
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const file = join(dir, path === '/' ? 'index.html' : path);
    readFile(file).then(
      (body) => {
        res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
        res.end(body);
      },
      () => {
        res.writeHead(404).end('not found');
      },
    );
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  return { origin: `http://127.0.0.1:${port}`, close: () => new Promise((d) => server.close(d)) };
}

/** The app's own faces, copied next to the composition page so it can use them. */
async function copyFaces(dir) {
  const faces = [
    ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2', 400],
    ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2', 500],
    ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2', 600],
  ];
  const css = [];
  for (const [spec, weight] of faces) {
    const name = spec.split('/').pop();
    await writeFile(join(dir, name), await readFile(require.resolve(spec)));
    css.push(
      `@font-face{font-family:'IBM Plex Sans';font-style:normal;font-weight:${weight};` +
        `font-display:block;src:url('${name}') format('woff2')}`,
    );
  }
  return css.join('\n');
}

/** Renders a composition page and shoots it whole. */
async function compose(browser, dir, html, size, file) {
  await writeFile(join(dir, 'index.html'), html);
  const { origin, close } = await serve(dir);
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    const failures = [];
    watchFontRequests(page, failures);
    await page.goto(`${origin}/index.html`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    if (failures.length) throw new Error(`composition: font requests failed: ${failures}`);
    await page.screenshot({ path: file });
    await context.close();
  } finally {
    await close();
    await context.close().catch(() => {});
  }
  return file;
}

/** The overview in both appearances, split corner to corner: dark above, light below. */
async function dashboardSplit(browser, context, dir) {
  const shots = {};
  for (const mode of ['dark', 'light']) {
    const page = await newPage(context);
    await signIn(page, { 'badlen-theme-mode': mode });
    shots[mode] = await shoot(
      page,
      { name: `dashboard-split (${mode})`, route: '/' },
      join(dir, `split-${mode}.png`),
    );
    await page.close();
  }
  const width = VIEWPORT.width * SCALE;
  const height = VIEWPORT.height * SCALE;
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:#000}
    .wrap{position:relative;width:${width}px;height:${height}px;overflow:hidden}
    .wrap img{position:absolute;inset:0;width:100%;height:100%}
    .light{clip-path:polygon(100% 0,100% 100%,0 100%)}
  </style>
  <div class="wrap"><img src="split-dark.png"><img class="light" src="split-light.png"></div>`;
  return compose(browser, dir, html, { width, height }, join(OUT_DIR, 'dashboard-split.png'));
}

/** Left to right, picked so no two bands share a ground or an accent; the default palette first. */
const SLICES = [
  ['tokyo-night', 'light'],
  ['solarized', 'dark'],
  ['ayu', 'light'],
  ['dracula', 'dark'],
  ['gruvbox', 'light'],
  ['high-contrast', 'dark'],
  ['badlen', 'light'],
];

/** The overview cut into parallel slanted bands of equal width, one palette per band. */
async function themeSlices(browser, context, dir) {
  for (const [skin, mode] of SLICES) {
    const page = await newPage(context);
    await signIn(page, { 'badlen-skin': skin, 'badlen-theme-mode': mode });
    await shoot(
      page,
      { name: `theme-slices (${skin}, ${mode})`, route: '/' },
      join(dir, `slice-${skin}-${mode}.png`),
    );
    await page.close();
  }
  const width = VIEWPORT.width * SCALE;
  const height = VIEWPORT.height * SCALE;
  const band = width / SLICES.length;
  // Each cut leans this far over the full height: about 15 degrees.
  const lean = Math.round(height * 0.27);
  const cut = (i) => i * band + lean / 2;
  const layers = SLICES.map(([skin, mode], i) => {
    const [l, r] = [i === 0 ? -lean : cut(i), i === SLICES.length - 1 ? width + lean : cut(i + 1)];
    const polygon = `${l}px 0,${r}px 0,${r - lean}px 100%,${l - lean}px 100%`;
    return `<img src="slice-${skin}-${mode}.png" style="clip-path:polygon(${polygon})">`;
  }).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:#000}
    .wrap{position:relative;width:${width}px;height:${height}px;overflow:hidden}
    .wrap img{position:absolute;inset:0;width:100%;height:100%}
  </style>
  <div class="wrap">${layers}</div>`;
  return compose(browser, dir, html, { width, height }, join(OUT_DIR, 'theme-slices.png'));
}

/** The phone pair: the overview, and the same view with the drawer out. */
async function mobilePair(browser, context, dir) {
  const page = await newPage(context);
  await page.setViewportSize(PHONE);
  await signIn(page);
  await shoot(page, { name: 'mobile (overview)', route: '/' }, join(dir, 'phone-a.png'));
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.waitForTimeout(700);
  await assertFonts(page, 'mobile (drawer)');
  await page.screenshot({ path: join(dir, 'phone-b.png') });
  await page.close();

  const pad = 20 * SCALE;
  const gap = 30 * SCALE;
  const w = PHONE.width * SCALE;
  const h = PHONE.height * SCALE;
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;background:#0b0b0d}
    .row{display:flex;gap:${gap}px;padding:${pad}px;width:max-content}
    .row img{display:block;width:${w}px;height:${h}px}
  </style>
  <div class="row"><img src="phone-a.png"><img src="phone-b.png"></div>`;
  return compose(
    browser,
    dir,
    html,
    { width: 2 * w + gap + 2 * pad, height: h + 2 * pad },
    join(OUT_DIR, 'mobile.png'),
  );
}

/**
 * One tile per theme, each split along the diagonal: the dark appearance above
 * the line, the light one below, so both are visible without a second image.
 *
 * Sizes are driven by the width GitHub actually renders the README at (880 CSS
 * px, see the `width` attribute on the img): the file is exactly twice that, so
 * a 26px label lands at 13px on the page, and the crop is tight enough that the
 * net worth figure and the allocation ring stay readable at that scale.
 */
async function themeGallery(browser, context, dir) {
  const README_WIDTH = 880;
  const FILE_WIDTH = README_WIDTH * 2;
  const COLUMNS = 3;
  const PAD = 30;
  const GAP = 28;
  const LABEL = 46;
  // Region of the overview each tile shows, in CSS pixels: the net worth figure
  // and its chart, the allocation ring with its legend, and the first row of key
  // figures. The sidebar is left out on purpose: dropping it buys back the width
  // that keeps this readable once the file is halved to the README's 880 px.
  const CROP = { x: 264, y: 32, w: 1000, h: 712 };
  const tileWidth = Math.floor((FILE_WIDTH - 2 * PAD - (COLUMNS - 1) * GAP) / COLUMNS);
  const tileHeight = Math.round((tileWidth * CROP.h) / CROP.w);
  const rows = Math.ceil(SKINS.length / COLUMNS);

  for (const [skin] of SKINS) {
    for (const mode of ['dark', 'light']) {
      const page = await newPage(context);
      await signIn(page, { 'badlen-skin': skin, 'badlen-theme-mode': mode });
      await shoot(
        page,
        { name: `theme-gallery (${skin}, ${mode})`, route: '/' },
        join(dir, `tile-${skin}-${mode}.png`),
      );
      await page.close();
    }
  }

  const zoom = tileWidth / (CROP.w * SCALE);
  const layer = (skin, mode) =>
    `background-image:url('tile-${skin}-${mode}.png');` +
    `background-size:${VIEWPORT.width * SCALE * zoom}px ${VIEWPORT.height * SCALE * zoom}px;` +
    `background-position:-${CROP.x * SCALE * zoom}px -${CROP.y * SCALE * zoom}px`;

  const faceCss = await copyFaces(dir);
  const tiles = SKINS.map(
    ([skin, label]) => `<figure>
      <div class="tile">
        <span class="dark" style="${layer(skin, 'dark')}"></span>
        <span class="light" style="${layer(skin, 'light')}"></span>
        <span class="edge"></span>
      </div>
      <figcaption>${label}</figcaption>
    </figure>`,
  ).join('\n');

  const html = `<!doctype html><meta charset="utf-8"><style>
    ${faceCss}
    html,body{margin:0}
    body{
      background:#121210;padding:${PAD}px;
      font-family:'IBM Plex Sans',ui-sans-serif,system-ui,sans-serif;
      -webkit-font-smoothing:antialiased;
    }
    .grid{display:grid;grid-template-columns:repeat(${COLUMNS},${tileWidth}px);gap:${GAP}px}
    figure{margin:0}
    .tile{position:relative;width:${tileWidth}px;height:${tileHeight}px;overflow:hidden;
      border-radius:8px}
    .tile span{position:absolute;inset:0;display:block}
    /* Dark above the diagonal, light below, as in dashboard-split.png. */
    .light{clip-path:polygon(100% 0,100% 100%,0 100%)}
    /* The seam, drawn once in a neutral so it reads on either appearance. */
    .edge{background:linear-gradient(to bottom right,transparent calc(50% - 1px),
      rgba(128,128,128,.55) calc(50% - 1px),rgba(128,128,128,.55) calc(50% + 1px),
      transparent calc(50% + 1px));
      box-shadow:inset 0 0 0 1px rgba(128,128,128,.28);border-radius:8px}
    figcaption{margin-top:14px;font-size:26px;font-weight:500;letter-spacing:.005em;
      color:#b7b3a7}
  </style>
  <div class="grid">${tiles}</div>`;

  const height = 2 * PAD + rows * (tileHeight + 14 + LABEL - 14) + (rows - 1) * GAP;
  return compose(
    browser,
    dir,
    html,
    { width: FILE_WIDTH, height },
    join(OUT_DIR, 'theme-gallery.png'),
  );
}

/* --------------------------------------------------------------- encoding, */

/**
 * WebP at the showcase's 0.9, encoded by the browser that took the capture. Not
 * pngquant: its 256-colour palette spends nothing on the logo's few pixels, and
 * turned the sock grey and the coin green.
 */
async function encode(browser, files) {
  if (FORMAT === 'png') return;
  const page = await browser.newPage();
  for (const file of files) {
    const png = await readFile(file);
    const b64 = await page.evaluate(
      async (src) => {
        const bitmap = await createImageBitmap(await (await fetch(src)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return btoa(binary);
      },
      `data:image/png;base64,${png.toString('base64')}`,
    );
    const webp = Buffer.from(b64, 'base64');
    const out = file.replace(/\.png$/, '.webp');
    await writeFile(out, webp);
    await rm(file);
    console.log(`  ${out.replace(`${REPO}/`, '')}  ${kb(png.length)} -> ${kb(webp.length)}`);
  }
  await page.close();
}

const kb = (bytes) => `${Math.round(bytes / 1024)} kB`;

/* ------------------------------------------------------------------- main, */

const dir = REUSE ?? (await mkdtemp(join(tmpdir(), 'badlen-screenshots-')));
if (REUSE) await mkdir(REUSE, { recursive: true });
await mkdir(OUT_DIR, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROMIUM });
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: SCALE,
  reducedMotion: 'reduce',
});
const written = [];

try {
  const pages = PAGE_SHOTS.filter((shot) => want(shot.name));
  if (pages.length) {
    const page = await newPage(context);
    await signIn(page);
    for (const shot of pages) {
      console.log(`- ${shot.name}`);
      written.push(await shoot(page, shot, join(OUT_DIR, `${shot.name}.png`)));
    }
    await page.close();
  }
  if (want('dashboard-split')) {
    console.log('- dashboard-split');
    written.push(await dashboardSplit(browser, context, dir));
  }
  if (want('theme-slices')) {
    console.log('- theme-slices');
    written.push(await themeSlices(browser, context, dir));
  }
  if (want('mobile')) {
    console.log('- mobile');
    written.push(await mobilePair(browser, context, dir));
  }
  if (want('theme-gallery')) {
    console.log('- theme-gallery');
    written.push(await themeGallery(browser, context, dir));
  }
  console.log(`\n${written.length} shots written, encoding:`);
  await encode(browser, written);
} finally {
  await context.close();
  await browser.close();
}

if (!REUSE) await rm(dir, { recursive: true, force: true });
