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
 * directory is the README's set, taken by `apps/web/scripts/screenshots.mjs` in English.
 * The line between the two is drawn now: `docs/screenshots/` holds the six pictures the
 * README itself shows, and everything else a reader is shown of the application comes from
 * here, in both languages, for the gallery the site serves at `/docs/screens/`.
 *
 * ## Why some entries are a frame rather than a screen
 *
 * A whole window photographed at 1440 and drawn 720 wide on a page is halved, and halving
 * is where this set lost its legibility: every figure in it arrives with half the detail
 * it was drawn with, and no amount of capture density gives that back, because the loss
 * happens in the reader's browser rather than in the encoder. Measured on the showcase as
 * it stood: a x3 capture and a lossless encode together bought 1.5 dB at that size, while
 * the halving alone costs far more than any of them.
 *
 * So an entry can name a *part* of a screen -- one card, one chart, one grid of four --
 * and the image is of that part alone, with the sidebar and the top bar outside it. The
 * frame is then drawn two or three times larger than the same thing inside a whole-window
 * shot, which is the whole gain, and `density` follows from the box's own width so that
 * a narrow frame still arrives with more pixels than the page will draw it with.
 *
 * Whole screens stay: a page that has to say where the reader is needs the shell in the
 * picture. Frames are an addition to that set, never a replacement for it.
 *
 * WebP by default, encoded by the browser that took the capture (`FORMAT=png` for the raw
 * PNG). A screenshot of a dark interface is a photograph of flat areas and thin text, which
 * is what WebP is good at: it needs no optimiser (`pngquant`, `oxipng`, neither of which is
 * installed here or in the Playwright image) and it lands at a fraction of the weight. Every image's weight is printed, and so is the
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
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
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
const SKIN = process.env.SKIN ?? 'tokyo-night';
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
/**
 * How many pixels wide a framed part is captured at, whatever its density works out to.
 *
 * It is the width the showcase draws its widest image with: 864 css pixels on a screen of
 * two device pixels each, rounded up. A frame narrower than that would be enlarged by the
 * page and arrive soft, which is the defect frames exist to remove.
 */
const FRAME_WIDTH = Number(process.env.FRAME_WIDTH ?? 1800);
/** The ceiling on a frame's density: past it the file grows faster than the page can use. */
const FRAME_MAX_SCALE = Number(process.env.FRAME_MAX_SCALE ?? 4);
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

/* -------------------------------------------------------------- the frames, */

/**
 * How a card is pointed at, and why by its shape rather than by what is written in it.
 *
 * `Card` in `apps/web/src/components/ui.tsx` draws exactly this pair of classes and every
 * card of the application comes from it, so one selector reaches all of them. The obvious
 * alternative -- the heading above each one -- is a sentence of the interface, and these
 * images are taken in whichever language `UI_LANG` names: a frame written against the
 * French title would silently frame the wrong card, or nothing at all, on the English run.
 *
 * Which card is then said with an index into the page, and an index is only as stable as
 * the page it counts in: that is what every frame's `is` guards, below.
 */
const CARD = '.rounded-card.bg-surface';

/**
 * What a frame has to still be, or the screen is refused rather than mis-framed.
 *
 * An index into a page is a guess about a layout, and a layout changes. Nothing about a
 * frame that has slid onto the wrong card looks wrong in the file it writes -- it is a
 * clean, sharp photograph of something else -- so the only moment it can be caught is
 * here, against the width the frame was written for. The tolerance is wide because the
 * box is the application's, not this file's: a card's height follows its data, and its
 * width follows the window, which is fixed.
 */
const FRAME_WIDTH_TOLERANCE = 0.12;

/** How far a frame is allowed to sit under a sticky header before it is refused. */
const FRAME_CLEARANCE = 8;

/**
 * The box a framed image is of, in css pixels of the page, or the reason there is none.
 *
 * `find` answers with one locator or several; several are taken together, which is how a
 * frame holds four cards of a grid that no single element wraps. The union is then padded,
 * held against the frame's declared width, and checked for being whole and uncovered --
 * a card half under a sticky header photographs as a card with a bar through it.
 */
async function frameBox(page, shot) {
  const found = shot.frame.find(page);
  const locators = Array.isArray(found) ? found : [found];

  for (const locator of locators) {
    const count = await locator.count();
    if (count !== 1) {
      return { why: `its frame matches ${count} elements of the page, not one` };
    }
  }
  // Scrolling to the last of them puts the whole union as near the bottom of the window as
  // the page allows, which is where the adjustment below has the most room to work from.
  await locators[locators.length - 1].scrollIntoViewIfNeeded();

  const pad = shot.frame.pad ?? 12;
  /** The union of the frame's boxes, padded, in the window's own coordinates. */
  const union = async () => {
    const boxes = [];
    for (const locator of locators) {
      const box = await locator.boundingBox();
      if (!box) return null;
      boxes.push(box);
    }
    return {
      left: Math.min(...boxes.map((b) => b.x)) - pad,
      top: Math.min(...boxes.map((b) => b.y)) - pad,
      right: Math.max(...boxes.map((b) => b.x + b.width)) + pad,
      bottom: Math.max(...boxes.map((b) => b.y + b.height)) + pad,
    };
  };

  let span = await union();
  if (!span) return { why: 'its frame found a box the page does not draw' };

  // `scrollIntoViewIfNeeded` moves the page by the least it can, which leaves a box that
  // is only just taller than the room above or below it hanging over an edge by a few
  // pixels. The rest of the scroll is asked for here, and only here: a frame still over an
  // edge after it is a frame the window genuinely cannot hold, which is refused below.
  const viewport = page.viewportSize();
  const overshoot =
    span.bottom > viewport.height
      ? span.bottom - viewport.height
      : span.top < FRAME_CLEARANCE
        ? span.top - FRAME_CLEARANCE
        : 0;
  if (overshoot !== 0) {
    await page.evaluate((by) => window.scrollBy(0, by), overshoot);
    span = await union();
    if (!span) return { why: 'its frame found a box the page does not draw' };
  }

  const { left, top, right, bottom } = span;

  const inner = right - left - 2 * pad;
  const drift = Math.abs(inner - shot.frame.is) / shot.frame.is;
  if (drift > FRAME_WIDTH_TOLERANCE) {
    return {
      why:
        `its frame is ${Math.round(inner)} css pixels wide where it was written for ` +
        `${shot.frame.is}: it is no longer on what it was pointed at`,
    };
  }

  if (left < 0 || top < FRAME_CLEARANCE || right > viewport.width || bottom > viewport.height) {
    return {
      why:
        `its frame does not fit the ${viewport.width}x${viewport.height} window once scrolled ` +
        `to (${Math.round(left)},${Math.round(top)})-(${Math.round(right)},${Math.round(bottom)})`,
    };
  }

  // What the page floats over the box. A sticky header or a fixed control is invisible to
  // a bounding box and plain in the image, and a frame exists precisely to leave the shell
  // out: photographing it with the header cutting across the card is the failure.
  const over = await page.evaluate(
    ({ x, y, w, h }) => {
      for (const el of document.querySelectorAll('body *')) {
        const position = getComputedStyle(el).position;
        if (position !== 'fixed' && position !== 'sticky') continue;
        const b = el.getBoundingClientRect();
        if (b.width < 1 || b.height < 1) continue;
        if (b.right <= x || b.left >= x + w || b.bottom <= y || b.top >= y + h) continue;
        // A sticky element that is an ancestor of the box is the box's own scroller, not
        // something drawn over it.
        if (el.contains(document.elementFromPoint(x + w / 2, y + h / 2))) continue;
        return `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')}`;
      }
      return null;
    },
    { x: left, y: top, w: right - left, h: bottom - top },
  );
  if (over) return { why: `a ${over} is floating over its frame` };

  return { box: { x: left, y: top, width: right - left, height: bottom - top } };
}

/**
 * The density a frame is captured at: enough pixels for the widest box the page draws it
 * in, and never more than `FRAME_MAX_SCALE`.
 *
 * It is derived from the declared width rather than stated per entry, so a frame says what
 * it is of and the file works out what that costs. A frame too narrow for the ceiling to
 * reach `FRAME_WIDTH` is captured at the ceiling and arrives slightly enlarged, which is
 * still several times what the same card gets inside a whole-window shot.
 */
function densityFor(shot) {
  if (!shot.frame) return SCALE;
  return Math.min(FRAME_MAX_SCALE, Math.max(SCALE, Math.ceil(FRAME_WIDTH / shot.frame.is)));
}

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
 *
 * Three fields ask for a window of its own rather than the shared one, and each is a
 * context rather than a setting, which is why they are named here: `height` for a frame
 * taller than `HEIGHT` (a frame has to fit the window whole, or it is refused), `width`
 * where the frame is of something the layout itself sizes against the window, and
 * `signedOut` for the one screen a reader meets before there is a session.
 */
const SHOTS = [
  { name: 'dashboard', route: '', about: 'the overview: net worth, its curve, its split' },
  { name: 'patrimoine', route: 'patrimoine', about: 'net worth, its double ring, the statement' },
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
  { name: 'parcours', route: 'parcours', about: 'the dates of a life laid against its wealth' },
  {
    name: 'outils',
    route: 'outils/interets-composes',
    about: 'the calculators, here compound interest',
  },
  { name: 'apprendre', route: 'apprendre', about: 'the course' },
  { name: 'progression', route: 'progression', about: 'what the reader has done with it' },
  { name: 'apparence', route: 'reglages/apparence', about: 'the twelve palettes' },
  /* --- the frames: a part of a screen, drawn two to four times larger --------- */

  {
    name: 'patrimoine-categories',
    route: 'patrimoine',
    about: 'the statement of the families, close enough to read each row and its bar',
    // The grid of category cards this framed became one statement card on 2026-10-22; the
    // name stays because the documentation and the front page both point at it.
    frame: { find: (page) => page.locator(CARD).nth(1), is: 1144 },
  },
  {
    name: 'performance-investissements',
    route: 'performance',
    about: 'the two readings of performance, without the shell around them',
    frame: { find: (page) => page.locator(CARD).first(), is: 1144 },
  },
  {
    name: 'budget-flux',
    route: 'budget',
    about: 'the cash-flow chart and the windows it is read over',
    frame: { find: (page) => page.locator(CARD).nth(1), is: 1144 },
  },
  {
    name: 'outils-interets',
    route: 'outils/interets-composes',
    about: 'the eleven calculators, and the one open: its fields, and the curve they draw',
    // The tab bar is in the frame because the sentence beside this image counts the
    // calculators, and a panel on its own would show one.
    frame: {
      find: (page) => [page.locator('[role="tablist"]'), page.locator('[role="tabpanel"]')],
      is: 1144,
    },
  },
  {
    name: 'apprendre-chapitres',
    route: 'apprendre',
    about: 'the first four chapters of the course, close enough to read their summaries',
    frame: {
      find: (page) => [page.locator(CARD).nth(1), page.locator(CARD).nth(4)],
      is: 1144,
      pad: 6,
    },
  },

  /* --- the documentation's frames: one per page that describes a screen ------ */

  {
    name: 'ajouter-groupes',
    route: 'ajouter',
    about: 'the three groups of the add hub, and what each one creates',
    // Taller than every other entry because the three groups are 957 css pixels of page
    // and a frame has to fit the window whole.
    height: 1100,
    frame: {
      find: (page) => [page.locator('section').nth(0), page.locator('section').nth(2)],
      is: 1024,
    },
  },
  {
    name: 'ajouter-montant',
    route: 'ajouter/pea',
    about: 'the account form of a PEA, whose third box asks for cash rather than for a value',
    // Photographed in a narrower window than the rest, and the frame is why: the form
    // sizes itself against the window, so at 1440 the card is 1144 css pixels and arrives
    // at a column of text halved, with its labels at seven pixels. The labels are the
    // whole subject of the page beside it. At 1000 the same card is 704, which is the
    // width it is drawn at, and every word in it is readable.
    width: 1000,
    frame: { find: (page) => page.locator(CARD).first(), is: 704 },
  },
  {
    name: 'ligne-crayon',
    route: 'investissement',
    about: 'two rows of a holdings table, and the pencil that corrects each of them',
    prepare: async (page) => {
      await page.locator('a[href*="/compte/"]').first().click();
      await page.waitForURL(/\/compte\//, { timeout: 30_000 });
    },
    // The pencil is found by its icon rather than by its label: the label is a sentence of
    // the interface and this runs in both languages.
    frame: {
      find: (page) => [
        page.locator(':not(.sr-only) > table tbody tr').nth(1).locator('button').first(),
        page
          .locator(':not(.sr-only) > table tbody tr')
          .nth(2)
          .locator('button:has(svg.lucide-pencil)'),
      ],
      is: 333,
      pad: 10,
    },
  },
  {
    name: 'compte-lignes',
    route: 'investissement',
    about: 'the holdings of one account, with the cash pocket as a row of its own',
    prepare: async (page) => {
      await page.locator('a[href*="/compte/"]').first().click();
      await page.waitForURL(/\/compte\//, { timeout: 30_000 });
    },
    frame: {
      // Charts carry a visually hidden table of their values; these are the holdings table.
      find: (page) => [
        page.locator(':not(.sr-only) > table thead'),
        page.locator(':not(.sr-only) > table tbody tr').last(),
      ],
      is: 1142,
    },
  },
  {
    name: 'anneau-sidebar',
    route: '',
    about: 'the progress ring in the top bar, which is the way into the achievements',
    // The ring is the first menu of the bar; the account's menu is the last, so the frame
    // takes the whole group of controls between them.
    frame: {
      find: (page) => [
        page.locator('header button[aria-expanded]').first(),
        page.locator('header button[aria-expanded]').last(),
      ],
      is: 294,
      pad: 0,
    },
  },
  {
    name: 'dashboard-cartes',
    route: '',
    about: 'the wide card and the narrow one beside it, which is the whole top of the overview',
    frame: { find: (page) => [page.locator(CARD).first(), page.locator(CARD).nth(1)], is: 1144 },
  },
  {
    name: 'dashboard-vignettes',
    route: '',
    about: 'the grid of key figures at the foot of the overview',
    frame: { find: (page) => [page.locator(CARD).nth(3), page.locator(CARD).nth(11)], is: 1144 },
  },
  {
    name: 'operations-filtres',
    route: 'operations',
    about: 'the six filters of the ledger, with one of them set and reading back as a chip',
    // A chip is only drawn for a filter that is on, and the sentence this image serves is
    // about the chips. The search box is the one filter a reader can set without opening
    // anything, and the demonstration refuses no `GET`.
    prepare: async (page) => {
      await page.locator('input[type="search"]').fill(UI_LANG === 'en' ? 'Rent' : 'Loyer');
      await page.waitForTimeout(1_500);
    },
    frame: { find: (page) => page.locator(CARD).first(), is: 1144 },
  },
  {
    name: 'conseils-cartes',
    route: 'conseils',
    about: 'the health score and two advice cards, one of each severity',
    frame: { find: (page) => [page.locator(CARD).first(), page.locator(CARD).nth(2)], is: 1144 },
  },
  {
    name: 'projections-jalons',
    route: 'projections',
    about: 'the ladder of milestones, each read as a month crossed or a month to come',
    frame: { find: (page) => page.locator(CARD).nth(1), is: 1144 },
  },
  {
    name: 'objectifs-base',
    route: 'objectifs',
    about: 'the safety cushion card, which is the only place the two figures are asked for',
    frame: { find: (page) => page.locator(CARD).first(), is: 1144 },
  },
  {
    name: 'objectifs-cartes',
    route: 'objectifs',
    about: 'the project goals, one per standing the card can read',
    // Taller than the window the rest are taken in: the demonstration's seven goals are
    // what make this image, since between them they read every standing a card can, and
    // the list is 764 css pixels of page that starts below the cushion card.
    height: 1250,
    frame: { find: (page) => page.locator(CARD).nth(1), is: 1144 },
  },
  {
    name: 'projections-independance',
    route: 'projections',
    about: 'the independence card at the foot of the page, and the four tiles it answers with',
    // The last card rather than an index: three cards precede it today and the page has
    // gained one before.
    height: 1250,
    frame: { find: (page) => page.locator(CARD).last(), is: 1144 },
  },
  {
    name: 'performance-mensuelle',
    route: 'performance',
    about: 'the month-by-month grid, and the switch between its two readings',
    // By its switch and its table, not by index: the benchmark card above it is drawn only
    // when the benchmark's prices answer, so a count of cards lands on another one.
    frame: {
      find: (page) =>
        page
          .locator(CARD)
          .filter({ has: page.locator('[role="group"]') })
          .filter({ has: page.locator('table') }),
      is: 1144,
    },
  },
  {
    name: 'evolution-derive',
    route: 'evolution',
    about: 'allocation drift: every month as a hundred percent, split by category',
    frame: { find: (page) => page.locator(CARD).nth(3), is: 1144 },
  },
  {
    name: 'frais-fonds',
    route: 'frais',
    about: 'the ongoing-charge table, one editable box per line and no save button anywhere',
    frame: { find: (page) => page.locator(CARD).nth(5), is: 1144 },
  },
  {
    name: 'apparence-preferences',
    route: 'reglages/apparence',
    about: 'the display preferences, and the palette preview drawn beside their list',
    frame: { find: (page) => page.locator(CARD).first(), is: 912 },
  },
  {
    name: 'donnees-export',
    route: 'reglages/donnees',
    about: 'the question an export opens on, and the two boxes that answer it',
    // The choice and nothing under it. The whole card would carry the export button and
    // the import control with it, and on the demonstration account both are drawn locked
    // -- a true thing about that account and a false one about the product.
    frame: { find: (page) => page.locator('[role="radiogroup"]'), is: 870 },
  },
  {
    name: 'connexion-demo',
    route: 'connexion',
    signedOut: true,
    about: 'the sign-in card, and the one-click way into the demonstration under it',
    frame: { find: (page) => page.locator('form').locator('xpath=..'), is: 384, pad: 16 },
  },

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
  {
    name: 'mobile-parcours',
    route: 'parcours',
    phone: true,
    about: 'the thread that stands for the frise and the chronology on a phone',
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
  // Every subset of a face lists U+20 in its range, so a bare `check` stays false until all
  // of them are loaded; asking about the sample `loadFonts` loaded checks the right subset.
  const missing = await page.evaluate(
    (faces) => faces.filter((face) => !document.fonts.check(face, '€0123456789.,%')),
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
  await openRoute(page, BASE, shot.route, {
    refusing: `photographing ${shot.name}`,
    // The guard exists to catch a lost session, and the one entry that is photographed
    // signed out answers at /connexion on purpose: for it, arriving there is the shot.
    guard: !shot.signedOut,
  });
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

  // A framed entry is scrolled onto its box before the pointer is parked: scrolling an
  // element into view leaves whatever it passed under lit, and the park is what puts that
  // out again.
  let clip;
  if (shot.frame) {
    const framed = await frameBox(page, shot);
    if (framed.why) return { ok: false, why: framed.why };
    clip = framed.box;
  }

  // The pointer is parked before the page is given its last chance to settle, so the
  // transition that puts a hover out is over by the time the shutter opens.
  await rest(page);
  const still = await waitForStillness(page, { timeout: 8_000 });

  const image = await develop(inspector, await page.screenshot(clip ? { clip } : undefined));
  if (image.colours < MIN_COLOURS || image.dominance > MAX_DOMINANCE) {
    return {
      ok: false,
      why:
        `the image holds ${image.colours} distinct colour(s) and one of them covers ` +
        `${Math.round(image.dominance * 100)}% of it: this is a photograph of nothing`,
    };
  }
  return { ok: true, ...image, still, clip };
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
console.log(`  framed entries are captured ${FRAME_WIDTH} px wide, up to x${FRAME_MAX_SCALE}`);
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
function frameFor(session, phone, density, width, height, signedOut) {
  return {
    // A signed-out entry is photographed by a browser that has never signed in. Reusing
    // the session and signing out instead would leave the account's own preferences and
    // its last route behind, and the screen this photographs is the one a visitor meets.
    storageState: signedOut ? undefined : session,
    viewport: phone ? PHONE : { width, height },
    deviceScaleFactor: density,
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

  /**
   * One page per frame and density, opened the first time a shot asks for that pair.
   *
   * The density is in the key because `deviceScaleFactor` is fixed at a context's birth:
   * a frame that needs three pixels per css pixel cannot be a setting changed between two
   * shots, it is a second browser context. There are two or three of them in a run, and
   * each costs one page load.
   */
  const pages = new Map();
  const pageFor = async (phone, density, width, height, signedOut) => {
    const key =
      `${phone ? 'phone' : 'desktop'}@${density}@${width}x${height}` + `${signedOut ? '@out' : ''}`;
    if (pages.has(key)) return pages.get(key);
    const context = await browser.newContext(
      frameFor(session, phone, density, width, height, signedOut),
    );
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
    const page = await pageFor(
      Boolean(shot.phone),
      densityFor(shot),
      shot.width ?? WIDTH,
      shot.height ?? HEIGHT,
      Boolean(shot.signedOut),
    );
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
      console.log(
        `: REFUSED, ${result.why}${stale ? ' — the image a previous run left under that name was removed' : ''}`,
      );
      continue;
    }
    await writeFile(file, result.buffer);
    const { size } = await stat(file);
    written.push({ ...shot, file, size, ...result });
    console.log(
      `: ${result.width}x${result.height}, ${kb(size)}, ${result.colours} colours` +
        (shot.frame
          ? `, framed on ${Math.round(result.clip.width)}x${Math.round(result.clip.height)} ` +
            `css px at x${densityFor(shot)} (x${(WIDTH / result.clip.width).toFixed(2)} the ` +
            `detail of the whole window)`
          : '') +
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

/**
 * The width, in css pixels of the application, each image in this directory is of.
 *
 * It is written because the page that draws one has no way to work it out. A file is
 * 2336 pixels wide; whether that is a card the app drew 1168 wide at two pixels each or
 * one it drew 584 wide at four is not in the file, and the difference decides whether the
 * image arrives at the size the reader would see on their own screen or at twice it.
 *
 * Merged rather than replaced, and the refused are taken out of it: naming screens on the
 * command line retakes some of a set, and a manifest rewritten from that run alone would
 * forget every image it did not touch.
 */
const MANIFEST = join(OUT_DIR, 'frames.json');
const previous = await readFile(MANIFEST, 'utf8').then(JSON.parse, () => ({}));
const manifest = { ...previous };
for (const shot of refused) delete manifest[shot.name];
for (const shot of written) {
  manifest[shot.name] = Math.round(shot.clip ? shot.clip.width : shot.width / densityFor(shot));
}
await writeFile(
  MANIFEST,
  JSON.stringify(Object.fromEntries(Object.entries(manifest).sort()), null, 2) + '\n',
);

/**
 * When each image was taken, which the file itself cannot say and git only half says: a
 * retake that comes back byte for byte leaves the image's last commit on the day it
 * changed, and `showcase-status.mjs` would call a current capture late for ever. Written
 * here, merged like the manifest, so a run that names screens dates those alone.
 */
const TAKEN = join(OUT_DIR, 'taken.json');
const taken = await readFile(TAKEN, 'utf8').then(JSON.parse, () => ({}));
for (const shot of refused) delete taken[shot.name];
const now = new Date().toISOString();
for (const shot of written) taken[shot.name] = now;
await writeFile(
  TAKEN,
  JSON.stringify(Object.fromEntries(Object.entries(taken).sort()), null, 2) + '\n',
);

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
