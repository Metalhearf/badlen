/**
 * The product's own screens, photographed from a running instance: one image per screen.
 *
 * This exists because the images a project shows the world go stale the day a screen
 * changes, and a stale screenshot does more harm than none: it promises a product that no
 * longer exists, and nobody notices, because an image never fails a test. So the set is
 * not a sitting of captures but a command, and retaking it costs one line.
 *
 * ## Why the demonstration account, and not a reader's own
 *
 * Three reasons, and the third is the one that matters most. Its data is synthetic, so no
 * real holding, no real balance and no real name reaches an image that ends up on a public
 * page. It covers sixteen years of history, which is what fills the curves these screens
 * exist to draw. And it is reproducible: `apps/api/src/demo/demo-model.ts` derives every
 * figure from the *age* of a day rather than from the calendar, and the instance re-anchors
 * the account to today once a day, so the same screen taken a week later holds the same
 * amounts and the same curve shapes — only the dates written on the axes have moved.
 *
 * That is the honest extent of "reproducible" here, and it is stated rather than implied:
 * this photographs a live instance, so what it can hold still is the framing (one viewport,
 * one density, one palette, one language, one set of stored preferences) and the moment
 * (nothing is photographed until the page has stopped drawing). The data is as steady as
 * the demonstration seed is, which is very.
 *
 * ## Why a blank image cannot be written
 *
 * A screen that fails to load does not fail loudly on its own: React draws an error
 * boundary, or nothing at all, and the capture succeeds. The file is then written, weighs
 * nothing, and ships. Two guards stand against that, one before the shutter and one after:
 *
 *  - before, `waitForContent` (shared with every sweep in this directory) refuses a page
 *    still showing skeletons, still announcing itself busy, showing the route's error
 *    boundary, or whose text has not settled;
 *  - after, the image itself is decoded and measured. An image whose sampled pixels hold
 *    fewer than `MIN_COLOURS` distinct colours, or in which one colour covers more than
 *    `MAX_DOMINANCE` of them, is a photograph of nothing and is refused.
 *
 * A refused screen writes no file, and **deletes the file a previous run left** under that
 * name, because a set that silently keeps yesterday's image for the one screen that broke
 * is exactly the lie this tool exists to prevent. The run then ends on a non-zero status
 * naming every screen it could not take.
 *
 * ## Where the images go, and in what format
 *
 * `docs/showcase/<language>/`, beside `docs/screenshots/` and never inside it: that
 * directory is the README's set, taken by `apps/web/scripts/screenshots.mjs` in English,
 * in one appearance, with composites the README needs and a public page does not. Which of
 * the two sets survives is a decision, not a side effect of a tool run.
 *
 * WebP by default, encoded by the browser that took the capture (`FORMAT=png` for the raw
 * PNG). A screenshot of a dark interface is a photograph of flat areas and thin text, which
 * is what WebP is good at: it needs none of the optimisers `docs/screenshots` depends on
 * (`pngquant`, `oxipng`, neither of which is installed here or in the Playwright image) and
 * it lands at a fraction of the weight. Every image's weight is printed, and so is the
 * total: these go on a public page, where weight is a feature.
 *
 * ## Running it
 *
 * Against a stack you have already started, seeded with `DEMO_SEED_ENABLED=true`, from the
 * Playwright image that matches the pinned version (the host has no browser libraries):
 *
 *   docker run --rm --network host -v "$PWD:$PWD" -w "$PWD" \
 *     -e BASE=http://localhost:3047 \
 *     -e CHROMIUM_PATH=/ms-playwright/chromium-1194/chrome-linux64/chrome \
 *     mcr.microsoft.com/playwright:v1.63.0-noble node tools/showcase.mjs
 *
 * On a machine with those libraries, `BASE=… pnpm showcase`. Naming screens on the command
 * line takes only those: `pnpm showcase dashboard patrimoine`.
 *
 * This is NOT part of `pnpm test`. It needs a live instance and a browser. See
 * tools/README.md.
 */
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  openRoute,
  signInOnce,
  waitForContent,
  waitForStillness,
} from './lib/badlen-page.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The instance to photograph. Always an address given from outside; never one in here. */
const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
/**
 * The language of the interface. `UI_LANG` and not `LANG`: the latter is the shell's own
 * variable, already set to something like `fr_FR.UTF-8` on every machine this runs on, so
 * reading it would mean the tool is configured by accident.
 */
const UI_LANG = process.env.UI_LANG ?? 'fr';
/** Appearance and palette, as `ThemeProvider` stores them. */
const THEME = process.env.THEME ?? 'dark';
const SKIN = process.env.SKIN ?? 'badlen';
/** Where the images land. One directory per language, so two runs never overwrite. */
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, '../docs/showcase', UI_LANG);
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
/** How long a screen gets to show real content before it is refused. */
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);

/**
 * The frame every desktop image is taken in, and the height is the part worth explaining.
 *
 * 1440 wide is where the tables of this app are drawn whole: under 52rem they fold into
 * cards, and the account sheet loses its columns well before that.
 *
 * 960 high is a threshold rather than a taste. The sidebar gives its list of destinations
 * `windowHeight - 261` pixels and the list is 649 tall, so under 910 the last entries are
 * cut and the shot shows a navigation sliced across a word — true of a real window that
 * size, and a poor thing to show as the product. Above it the whole navigation is in frame.
 */
const WIDTH = Number(process.env.WIDTH ?? 1440);
const HEIGHT = Number(process.env.HEIGHT ?? 960);
/** The phone frame, for the two shots taken at one. */
const PHONE = { width: 414, height: 896 };
/** Pixels per CSS pixel. Two is what a modern screen shows; one halves the weight. */
const SCALE = Number(process.env.SCALE ?? 2);
/** `webp` or `png`. See the header for why WebP is the default. */
const FORMAT = process.env.FORMAT ?? 'webp';
/** WebP quality. 0.9 is where the text of this interface stops losing anything visible. */
const QUALITY = Number(process.env.QUALITY ?? 0.9);

/**
 * What tells an image of a screen from an image of nothing.
 *
 * Measured on a grid of one pixel in sixteen rather than on all of them: a page of this app
 * holds thousands of distinct colours and a blank one holds one or two, so the two are not
 * near each other and no precision is needed to tell them apart. `MAX_DOMINANCE` is the
 * second half, for the screen that drew its background and nothing else: the darkest page
 * here gives its ground about four fifths of the pixels, never all of them.
 */
const MIN_COLOURS = Number(process.env.MIN_COLOURS ?? 64);
const MAX_DOMINANCE = Number(process.env.MAX_DOMINANCE ?? 0.97);

/**
 * The state every image is taken in, written to the browser before the app's own scripts
 * run so no screen is ever photographed mid-change.
 *
 * Stated here and nowhere else — in particular not on the account over
 * `PATCH /auth/me/preferences`, which the demonstration refuses with a 403 like every other
 * write. It is not needed either: the store adopts only the keys the server actually holds
 * (`adoptServerPreferences` in `apps/web/src/lib/preferences.ts`), so a cached choice
 * stands on an account that has never stated one.
 */
const STORAGE = {
  // Bare strings, not JSON: `BARE_STRING_KEYS` in lib/preferences.ts, and a quoted value
  // would take effect nowhere, silently.
  'badlen:pref:lang': UI_LANG,
  'badlen-theme-mode': THEME,
  'badlen-skin': SKIN,
  // Anything but the word `collapsed` leaves the sidebar out, which is the shot.
  'badlen-sidebar': 'expanded',
  // The first-run card covers the top of every page until it is dismissed.
  'badlen:onboarding:dismissed': 'true',
};

/**
 * The faces the interface asks for (`index.css`, at the three weights `main.tsx` imports),
 * and the two families a capture has to prove it really drew.
 *
 * A `@font-face` whose file never arrives is not replaced by a same-named local font: the
 * page falls through to `system-ui` and to whatever fontconfig calls `monospace`, and every
 * figure in the image is then set in a typeface this product does not use. It looks
 * plausible, which is what makes it worth an assertion rather than a wait.
 */
const FACES = [
  '400 16px "IBM Plex Sans"',
  '500 16px "IBM Plex Sans"',
  '600 16px "IBM Plex Sans"',
  '400 16px "JetBrains Mono"',
  '500 16px "JetBrains Mono"',
  '600 16px "JetBrains Mono"',
];
const RENDER_CHECKS = [
  { family: 'IBM Plex Sans', probe: 'sans' },
  { family: 'JetBrains Mono', probe: 'mono' },
];

/* ------------------------------------------------------------- the screens, */

/**
 * Every screen this set holds, named here rather than discovered.
 *
 * Discovered is what the sweeps in this directory do, and it is right for them: a sweep
 * owes the same question to every page, so a page that ships without entering a list is a
 * page nothing measured. A showcase is the opposite. It is an argument about what the
 * product is, in a chosen order, and a screen enters it because somebody decided it says
 * something — which is a sentence a list can carry and a crawl cannot.
 *
 * `prepare` puts the view in the state the image is of, and runs before the page is
 * photographed but after it has loaded.
 */
const SHOTS = [
  { name: 'dashboard', route: '', about: 'the overview: net worth, its curve, its split' },
  { name: 'patrimoine', route: 'patrimoine', about: 'every account, by category' },
  {
    name: 'compte',
    // One account inside a category. The id is minted by the seed and differs between two
    // instances, so the sheet is reached by clicking a row rather than by an address that
    // would only ever hold on one database.
    route: 'investissement',
    about: 'one account: its lines, its cash, its latent tax',
    prepare: async (page) => {
      await page.locator('a[href*="/compte/"]').first().click();
      await page.waitForURL(/\/compte\//, { timeout: 30_000 });
    },
  },
  { name: 'lignes', route: 'lignes', about: 'every line held, whichever account holds it' },
  { name: 'operations', route: 'operations', about: 'the ledger of operations' },
  { name: 'performance', route: 'performance', about: 'money-weighted return, by window' },
  { name: 'evolution', route: 'evolution', about: 'sixteen years of net worth, by category' },
  { name: 'projections', route: 'projections', about: 'where the current trajectory lands' },
  { name: 'conseils', route: 'conseils', about: 'what the figures suggest doing' },
  { name: 'budget', route: 'budget', about: 'what comes in and what goes out' },
  { name: 'immobilier', route: 'immobilier', about: 'a property, its loan, its equity' },
  { name: 'frais', route: 'frais', about: 'what the envelopes cost to hold' },
  { name: 'objectifs', route: 'objectifs', about: 'goals and the cushion' },
  {
    name: 'outils',
    route: 'outils/interets-composes',
    about: 'the calculators, here compound interest',
  },
  { name: 'apprendre', route: 'apprendre', about: 'the course' },
  { name: 'progression', route: 'progression', about: 'what the reader has done with it' },
  { name: 'apparence', route: 'reglages/apparence', about: 'the twelve palettes' },
  {
    name: 'mobile-dashboard',
    route: '',
    phone: true,
    about: 'the overview on a phone',
  },
  {
    name: 'mobile-patrimoine',
    route: 'patrimoine',
    phone: true,
    about: 'the accounts on a phone',
  },
];

const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const unknown = wanted.filter((name) => !SHOTS.some((shot) => shot.name === name));
if (unknown.length) {
  console.error(`No such screen: ${unknown.join(', ')}`);
  console.error(`Known: ${SHOTS.map((s) => s.name).join(', ')}`);
  process.exit(2);
}
const schedule = wanted.length ? SHOTS.filter((shot) => wanted.includes(shot.name)) : SHOTS;

/* ----------------------------------------------------------------- the page, */

/**
 * Puts the view back at rest after a navigation or a click.
 *
 * The pointer stays where it last was, and whatever is under it stays lit: a row, a link or
 * the sidebar's own collapse chevron, photographed hovered as though that were the page's
 * resting state. Past the bottom right corner rather than in it, because a corner is still
 * inside the shell.
 */
async function rest(page) {
  const { width, height } = page.viewportSize() ?? { width: WIDTH, height: HEIGHT };
  await page.mouse.move(width + 40, height + 40);
}

/** Asks for every face by hand, then waits for the whole set to settle. */
async function loadFonts(page) {
  await page.evaluate(async (faces) => {
    // A sample with the glyphs that matter here: euro sign, digits, separators.
    await Promise.all(faces.map((face) => document.fonts.load(face, '€0123456789.,%')));
    await document.fonts.ready;
  }, FACES);
}

/**
 * Fails unless the chosen preferences are the ones the page is actually drawing.
 *
 * Asking the page rather than trusting the write: a renamed key, a server-side preference
 * that beats the cached one, or a value in the wrong shape each produce a complete set of
 * images in the wrong language or the wrong palette, and nothing about such a set looks
 * wrong until somebody opens one.
 */
async function assertPreferences(page, label) {
  const applied = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    'theme mode': document.documentElement.getAttribute('data-theme'),
    skin: document.documentElement.getAttribute('data-skin'),
  }));
  const wantedPrefs = { lang: UI_LANG, 'theme mode': THEME, skin: SKIN };
  for (const [key, value] of Object.entries(wantedPrefs)) {
    if (applied[key] !== value) {
      throw new Error(`${label}: the page is drawing ${key}=${applied[key]}, not ${value}`);
    }
  }
}

/**
 * Fails unless the self-hosted faces are loaded *and* the glyphs on screen came from them.
 *
 * `isCustomFont` is the decisive bit: it is false for anything fontconfig substituted,
 * which is the failure this guards against. The page is asked to point at one painted
 * element per family rather than this file guessing which tags carry which one.
 */
async function assertFonts(page, label) {
  const missing = await page.evaluate(
    (faces) => faces.filter((face) => !document.fonts.check(face)),
    FACES,
  );
  if (missing.length) throw new Error(`${label}: these faces never loaded: ${missing.join(', ')}`);

  const probes = await page.evaluate((checks) => {
    const found = {};
    for (const element of document.querySelectorAll('body *')) {
      const text = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent.trim())
        .join('');
      if (!text) continue;
      const box = element.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) continue;
      const family = getComputedStyle(element).fontFamily;
      for (const check of checks) {
        if (found[check.probe] || !family.startsWith(`"${check.family}"`)) continue;
        element.setAttribute('data-font-probe', check.probe);
        found[check.probe] = text.slice(0, 40);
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
        // A page with no figure on it is ordinary; a page with no text is not.
        if (probe === 'sans') throw new Error(`${label}: found no ${family} text to check`);
        continue;
      }
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: `[data-font-probe="${probe}"]`,
      });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      const used = fonts.filter((font) => font.glyphCount > 0);
      // The face carrying most of the glyphs is the one the text is set in; a handful of
      // glyphs elsewhere is the emoji font drawing an icon, which a reader's browser does
      // too.
      const main = used.length && used.reduce((a, b) => (b.glyphCount > a.glyphCount ? b : a));
      if (!main || !main.isCustomFont || !main.familyName.startsWith(family)) {
        throw new Error(
          `${label}: « ${probes[probe]} » is set in ${main ? main.familyName : 'nothing'} ` +
            `(downloaded: ${main ? main.isCustomFont : false}) rather than in the ` +
            `self-hosted ${family}`,
        );
      }
    }
  } finally {
    await cdp.detach();
    await page
      .evaluate(() => {
        for (const el of document.querySelectorAll('[data-font-probe]')) {
          el.removeAttribute('data-font-probe');
        }
      })
      .catch(() => {});
  }
}

/**
 * Font files the browser asked for and never got, which is the other half of the same
 * failure: a moved file or an unreachable path shows up here rather than as a figure in the
 * wrong typeface. A request the browser cancels itself is not that — a navigation aborts
 * whatever was in flight and the face is asked for again on the next page.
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

/* --------------------------------------------------------------- the image, */

/**
 * Measures a capture, and re-encodes it, in a browser page of its own.
 *
 * In the browser because that is where an image decoder and a WebP encoder already are:
 * doing either here would mean a dependency this directory does not have, for a job the
 * engine that took the capture does natively. The page is `about:blank` in a context of its
 * own, so nothing here can disturb the one being photographed.
 *
 * Returns what the image holds — how many distinct colours its sampled pixels carry, and
 * what share of them the commonest one covers — alongside the bytes to write. Those two
 * numbers are the whole blank-image guard, and they are reported rather than only tested,
 * so the margin a screen passes by is visible.
 */
async function develop(inspector, png) {
  const result = await inspector.evaluate(
    async ({ b64, format, quality, sample }) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);

      const counts = new Map();
      let sampled = 0;
      for (let y = 0; y < bitmap.height; y += sample) {
        for (let x = 0; x < bitmap.width; x += sample) {
          const i = (y * bitmap.width + x) * 4;
          // Five bits per channel: two colours a reader cannot tell apart should not count
          // as two, or an image of one gradient would pass for an image of a page.
          const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
          counts.set(key, (counts.get(key) ?? 0) + 1);
          sampled += 1;
        }
      }
      let commonest = 0;
      for (const n of counts.values()) if (n > commonest) commonest = n;

      let bytes = null;
      if (format !== 'png') {
        const encoded = await canvas.convertToBlob({ type: `image/${format}`, quality });
        const buffer = new Uint8Array(await encoded.arrayBuffer());
        let binary = '';
        for (let i = 0; i < buffer.length; i += 0x8000) {
          binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
        }
        bytes = btoa(binary);
      }
      return {
        width: bitmap.width,
        height: bitmap.height,
        colours: counts.size,
        dominance: commonest / sampled,
        bytes,
      };
    },
    { b64: png.toString('base64'), format: FORMAT, quality: QUALITY, sample: 4 },
  );
  return {
    ...result,
    buffer: result.bytes === null ? png : Buffer.from(result.bytes, 'base64'),
  };
}

/**
 * Takes one screen, or says why it could not.
 *
 * Returns `{ ok: true, … }` or `{ ok: false, why }`. The caller writes nothing for a screen
 * that answered the second shape, and takes away whatever a previous run left under its
 * name: a set holding yesterday's image for the one screen that broke today reads exactly
 * like a set that was taken whole.
 */
async function capture(page, shot, inspector) {
  await openRoute(page, BASE, shot.route, { refusing: `photographing ${shot.name}` });
  let content = await waitForContent(page, CONTENT_TIMEOUT);
  if (!content.ready) return { ok: false, why: content.why };

  if (shot.prepare) {
    await shot.prepare(page);
    content = await waitForContent(page, CONTENT_TIMEOUT);
    if (!content.ready) return { ok: false, why: `after preparing it, ${content.why}` };
  }

  await loadFonts(page);
  await assertPreferences(page, shot.name);
  await assertFonts(page, shot.name);
  if (page.fontFailures.length) {
    return { ok: false, why: `font requests failed: ${page.fontFailures.join(', ')}` };
  }

  // The pointer is parked before the page is given its last chance to settle, so the
  // transition that puts a hover out is over by the time the shutter opens.
  await rest(page);
  const still = await waitForStillness(page, { timeout: 8_000 });

  const image = await develop(inspector, await page.screenshot());
  if (image.colours < MIN_COLOURS || image.dominance > MAX_DOMINANCE) {
    return {
      ok: false,
      why:
        `the image holds ${image.colours} distinct colour(s) and one of them covers ` +
        `${Math.round(image.dominance * 100)}% of it: this is a photograph of nothing`,
    };
  }
  return { ok: true, ...image, still };
}

/* -------------------------------------------------------------------- run it, */

const kb = (bytes) => `${Math.round(bytes / 1024)} kB`;

if (!['webp', 'png'].includes(FORMAT)) {
  console.error(`FORMAT=${FORMAT}: only webp and png are written.`);
  process.exit(2);
}

await mkdir(OUT_DIR, { recursive: true });

console.log('='.repeat(78));
console.log(`SHOWCASE of ${BASE}`);
console.log(
  `  ${WIDTH}x${HEIGHT} at x${SCALE}, ${UI_LANG}, ${THEME} ${SKIN}, ${FORMAT}` +
    (FORMAT === 'webp' ? ` q${QUALITY}` : '') +
    `, into ${OUT_DIR}`,
);
console.log('='.repeat(78) + '\n');

const browser = await chromium.launch({ executablePath: CHROMIUM_PATH });
const written = [];
const refused = [];
let stopped = null;

/**
 * Both frames are a context of their own, built from one sign-in.
 *
 * `deviceScaleFactor`, `hasTouch` and `isMobile` are fixed at a context's birth, so a phone
 * shot cannot be a `setViewportSize` on the desktop one: that would photograph a 414-pixel
 * window of a desktop browser, which is not what the layout answers to. `hasTouch` is what
 * turns the `pointer-coarse` rules on, and those decide the size of every target in the
 * image.
 *
 * `timezoneId` and `locale` are stated rather than inherited: both reach the figures and
 * the dates on screen, and a machine's own are not a property of the product.
 */
function frameFor(session, phone) {
  return {
    storageState: session,
    viewport: phone ? PHONE : { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: SCALE,
    hasTouch: phone,
    isMobile: phone,
    locale: UI_LANG === 'en' ? 'en-GB' : 'fr-FR',
    timezoneId: 'Europe/Paris',
    // The charts of this app animate in. Reduced motion is both what a reader asking for it
    // sees and the only way a capture is of a chart rather than of a chart arriving.
    reducedMotion: 'reduce',
    colorScheme: THEME === 'light' ? 'light' : 'dark',
  };
}

try {
  const session = await signInOnce(browser, BASE);

  const inspectorContext = await browser.newContext();
  const inspector = await inspectorContext.newPage();
  await inspector.goto('about:blank');

  /** One page per frame, opened the first time a shot asks for that frame. */
  const pages = new Map();
  const pageFor = async (phone) => {
    const key = phone ? 'phone' : 'desktop';
    if (pages.has(key)) return pages.get(key);
    const context = await browser.newContext(frameFor(session, phone));
    await context.addInitScript((entries) => {
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    }, STORAGE);
    const page = await context.newPage();
    page.fontFailures = [];
    watchFontRequests(page, page.fontFailures);
    pages.set(key, page);
    return page;
  };

  for (const [index, shot] of schedule.entries()) {
    const file = join(OUT_DIR, `${shot.name}.${FORMAT}`);
    process.stdout.write(`[${index + 1}/${schedule.length}] ${shot.name} `);
    const page = await pageFor(Boolean(shot.phone));
    page.fontFailures.length = 0;
    const result = await capture(page, shot, inspector);
    if (!result.ok) {
      refused.push({ ...shot, why: result.why });
      // Whatever a previous run left here is now a claim about a screen this run could not
      // photograph. Taking it away is the point of refusing.
      const stale = await stat(file).then(
        () => true,
        () => false,
      );
      await rm(file, { force: true });
      console.log(`: REFUSED, ${result.why}${stale ? " — the image a previous run left under that name was removed" : ''}`);
      continue;
    }
    await writeFile(file, result.buffer);
    const { size } = await stat(file);
    written.push({ ...shot, file, size, ...result });
    console.log(
      `: ${result.width}x${result.height}, ${kb(size)}, ${result.colours} colours` +
        (result.still ? '' : ', still moving when it was taken'),
    );
  }
} catch (error) {
  stopped = error;
} finally {
  await browser.close();
}

/* --------------------------------------------------------------- the report, */

console.log('\n' + '='.repeat(78));

if (stopped) {
  console.log(
    `STOPPED after ${written.length} image(s): ${stopped.message}\n` +
      `Everything not named above was never attempted.`,
  );
}

if (written.length) {
  const total = written.reduce((n, shot) => n + shot.size, 0);
  const heaviest = written.reduce((a, b) => (b.size > a.size ? b : a));
  console.log(`${written.length} image(s) written to ${OUT_DIR}`);
  console.log(`  ${kb(total)} in all, heaviest ${heaviest.name}.${FORMAT} at ${kb(heaviest.size)}`);
}

if (refused.length) {
  console.log(`\n${refused.length} SCREEN(S) REFUSED, and no image was written for them:\n`);
  for (const shot of refused) console.log(`  ${shot.name} (/${shot.route}): ${shot.why}`);
}

if (refused.length || stopped) {
  console.error(
    `\nFAILED: ${refused.length} screen(s) refused` +
      `${stopped ? ' and the run stopped early' : ''}. ` +
      `The set in ${OUT_DIR} is incomplete.`,
  );
  process.exitCode = 1;
}
