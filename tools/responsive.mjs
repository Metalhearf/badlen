/**
 * Responsive sweep: every page of a running Badlen at several widths, measured.
 *
 * It reports facts and never an opinion. What it looks for is what an eye misses and
 * what a screenshot does not show:
 *
 *  - horizontal overflow of the document, and which element widens it, in pixels;
 *  - text drawn outside a card that scrolls, which is overflow the *document* never
 *    admits to (see the section below, it is the reason this file exists twice);
 *  - clipped text, measured as `scrollWidth > clientWidth`;
 *  - touch targets under 44 px, the size the platform guides ask for;
 *  - text under 12 px, unreadable on a phone;
 *  - everything the page threw, logged as an error, or asked for and did not get;
 *  - and page height.
 *
 * This is NOT part of `pnpm test`. It needs a live instance and a browser, and it takes
 * minutes. It is a tool you run when you want to know, not a gate. See tools/README.md.
 *
 * ## Two noise rules, both learned the hard way
 *
 * An element narrower than 4 px is a screen-reader label, clipped by construction: not
 * a defect. And one component repeated forty times is ONE defect, not forty, so every
 * list below is grouped by signature (tag plus its first classes) with a count of the
 * pages it appears on, rather than counted flat.
 *
 * ## What the first version of this got wrong
 *
 * It measured at `networkidle`, which on this app is *before* a `useQuery` started
 * during the first render has answered. On an account view it therefore measured the
 * loading skeleton and reported "no defect" on a page it had never seen. A measuring
 * tool that reassures wrongly is worse than no tool, so this one waits for content that
 * is really there and, when it never arrives, says so in a section of its own instead
 * of counting the page as clean.
 *
 * It also asked whether the *document* overflows, and a `min-w-[52rem]` table inside an
 * `overflow-x-auto` card widens the document by nothing at all. So it stayed silent
 * while euro amounts were drawn outside the card, cut mid-figure: the reader saw
 * "285 0". Amounts are now measured where they are actually painted, with a `Range`.
 *
 * And it signed in at every width, which got it refused by the rate limiter on the
 * eighth demo login. It signs in once now and replays that storage state.
 *
 * The sign-in click was subject to the same race as the measure, and worse. It chose its
 * path with `if (await demo.count())` right after `networkidle`, and the demo button only
 * exists once `GET /auth/config` has answered, so the count was sometimes 0, the click
 * never happened, and every route was then measured as the login form and reported as
 * having no defect. Intermittently, so a good run and a blind one printed the same shape
 * of report. Signing in is now a chain of assertions ending in a call to the API, and a
 * session that is not there stops the run instead of being measured around.
 *
 * And it watched only `pageerror`, which is the half of a broken page that a browser
 * happens to raise as an exception. A stale bundle serves its document with HTTP 200 and
 * then fails to import a chunk: a status-code check calls that page fine, React draws
 * "Une erreur est survenue", and a measure reads a short page with real text on it. So
 * console errors, requests that never landed and 4xx/5xx responses are collected too, and
 * a route showing the error boundary is filed as never measured rather than as clean.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// The browser, the sign-in and the wait for a rendered page are shared with the other
// tools here; the header above still tells what the sign-in cost to get right.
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
/** Where the screenshot of a page with a finding lands. Git ignores the default. */
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'responsive-out');
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;

const ALL_WIDTHS = [
  { w: 390, h: 844, name: 'phone' },
  { w: 430, h: 932, name: 'large phone' },
  { w: 768, h: 1024, name: 'tablet portrait' },
  { w: 1024, h: 768, name: 'tablet landscape' },
];
const WIDTHS = process.env.WIDTHS
  ? ALL_WIDTHS.filter((v) => process.env.WIDTHS.split(',').includes(String(v.w)))
  : ALL_WIDTHS;

/** Set ROUTES to measure a subset; it also turns link discovery off. */
const ROUTES_OVERRIDE = process.env.ROUTES ? process.env.ROUTES.split(',') : null;

/** How long a route gets to show real content before it is filed as unmeasured. */
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);

/* ------------------------------------------------------------- the measure -- */

/**
 * What runs INSIDE the page. Returns facts, never a verdict.
 *
 * One function rather than several because every section walks the same set of visible
 * elements, and that walk is the expensive part on a 9 000 px page.
 */
function measurePage(viewportW) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  };
  const classes = (el) =>
    el.className && typeof el.className === 'string'
      ? el.className.trim().split(/\s+/).slice(0, 3).join('.')
      : '';
  const name = (el) => {
    const c = classes(el);
    const text = (el.textContent || '').trim().slice(0, 30).replace(/\s+/g, ' ');
    return `${el.tagName.toLowerCase()}${c ? '.' + c : ''}${text ? ` « ${text} »` : ''}`;
  };
  const signature = (el) => `${el.tagName.toLowerCase()}.${classes(el)}`;
  /** A repeated component is one defect. Group by signature, keep one example. */
  const groupBy = (elements, key, example) => {
    const groups = new Map();
    for (const el of elements) {
      const k = key(el);
      if (!groups.has(k)) groups.set(k, { key: k, n: 0, example: example(el) });
      groups.get(k).n += 1;
    }
    return [...groups.values()].sort((a, b) => b.n - a.n);
  };
  /** True when something between `el` and the root already clips it away. */
  const clippedByAnAncestor = (el) => {
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (getComputedStyle(p).overflowX === 'visible') continue;
      if (p.getBoundingClientRect().right <= viewportW + 2) return true;
    }
    return false;
  };

  const all = [...document.querySelectorAll('body *')].filter(visible);

  // 1. Horizontal overflow of the document, and what widens it.
  //
  // The element sorting rightmost is NOT the answer: a clipped element keeps its full
  // rect, so a table inside a working scroller outranks the element actually pushing the
  // document right. On /positions that named a `min-w-[52rem]` table while the real
  // defect was an info dot 8 px away. Anything an ancestor already clips is dropped
  // here, and when that leaves nothing the overflow is reported without a culprit
  // rather than with a wrong one.
  const documentWidth = document.documentElement.scrollWidth;
  const overflows = documentWidth > viewportW + 2;
  const culprits = overflows
    ? all
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.right > viewportW + 2 && r.width > 8)
        .filter(({ el }) => !clippedByAnAncestor(el))
        .sort((a, b) => b.r.right - a.r.right)
        .slice(0, 3)
        .map(({ el, r }) => `${name(el)} overflows by ${Math.round(r.right - viewportW)} px`)
    : [];

  // 2. Text drawn outside a card that scrolls.
  //
  // The document does not overflow here, so section 1 is right and useless. What the
  // reader loses is a figure whose right half is past the edge of the card, cut
  // mid-number with no hint that it continues. Measured on the text itself, through a
  // Range over text NODES: an amount shares its span with the sr-only label naming its
  // column, so looking for leaf elements whose text is an amount finds zero in these
  // lists and reports a clean page it never looked at.
  //
  // Only auto/scroll boxes count. `scrollWidth > clientWidth` on an `overflow: visible`
  // box hides nothing, and checking it without that filter invents defects.
  const scrollers = all.filter((el) => {
    const ox = getComputedStyle(el).overflowX;
    return (ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 2;
  });
  const outOfFrame = [];
  for (const box of scrollers) {
    const rect = box.getBoundingClientRect();
    // The edge past which the box paints nothing: its content box, not its border box.
    const edge = rect.left + box.clientLeft + box.clientWidth;
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let cut = 0;
    let beyond = 0;
    let measured = 0;
    const examples = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent || '').trim();
      if (text.length < 2) continue;
      const parent = node.parentElement;
      if (!parent || !visible(parent)) continue;
      // Attribute the text to its innermost clipping box only, so a nested scroller is
      // not reported twice and a box clipped by something else is not blamed on this one.
      let inner = false;
      for (let p = parent; p && p !== box; p = p.parentElement) {
        if (getComputedStyle(p).overflowX !== 'visible') {
          inner = true;
          break;
        }
      }
      if (inner) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      range.detach();
      // Under 4 px wide is a screen-reader label, clipped by construction.
      if (r.width < 4) continue;
      measured += 1;
      if (r.right <= edge + 1) continue;
      const label = text.slice(0, 24).replace(/\s+/g, ' ');
      if (r.left < edge - 1) {
        // Straddling the edge: the worst of the two, the figure is cut mid-character.
        cut += 1;
        if (examples.length < 3)
          examples.push(`« ${label} » cut at ${Math.round(edge - r.left)} px`);
      } else {
        beyond += 1;
        if (examples.length < 3) {
          examples.push(`« ${label} » ${Math.round(r.left - edge)} px past the edge`);
        }
      }
    }
    if (!cut && !beyond) continue;
    outOfFrame.push({
      key: signature(box),
      n: cut + beyond,
      // A scroller that overflows while no text was measurable is a hole in this
      // measure, not a clean card, so the count is carried into the report.
      example:
        `${name(box)}: ${box.scrollWidth - box.clientWidth} px hidden, ` +
        `${cut} text(s) cut at the edge, ${beyond} fully outside, ` +
        `${measured} measured — ${examples.join('; ')}`,
    });
  }

  // 3. Clipped text. Under 4 px wide is a screen-reader label, clipped by construction.
  const clipped = groupBy(
    all.filter((el) => {
      if (el.children.length > 0) return false;
      if (el.clientWidth < 4) return false;
      const s = getComputedStyle(el);
      if (s.overflowX === 'auto' || s.overflowX === 'scroll') return false;
      if (s.textOverflow === 'ellipsis') return false;
      return el.scrollWidth > el.clientWidth + 2 && (el.textContent || '').trim().length > 2;
    }),
    signature,
    (el) => `${name(el)}, ${Math.round(el.scrollWidth - el.clientWidth)} px too wide`,
  );

  // 4. Touch targets under 44 px. Height alone is enough to bother a thumb.
  const clickable = all.filter(
    (el) =>
      ['button', 'a', 'input', 'select', 'summary'].includes(el.tagName.toLowerCase()) ||
      el.getAttribute('role') === 'button',
  );
  const smallTargets = groupBy(
    clickable.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.height < 44;
    }),
    signature,
    (el) => `${Math.round(el.getBoundingClientRect().height)} px, ${name(el)}`,
  );

  // 5. Text too small for a phone.
  const tinyText = groupBy(
    all.filter((el) => {
      if (el.children.length > 0 || (el.textContent || '').trim().length < 4) return false;
      const px = parseFloat(getComputedStyle(el).fontSize);
      return px > 0 && px < 12;
    }),
    (el) => `${parseFloat(getComputedStyle(el).fontSize)}px ${signature(el)}`,
    name,
  );

  return {
    height: document.body.scrollHeight,
    documentWidth,
    overflows,
    culprits,
    outOfFrame,
    clipped,
    targets: smallTargets,
    tinyText,
  };
}

/* ------------------------------------------------------------------- run it -- */

// A read-only mount (the Playwright image gets the repo that way) must not cost the
// measures: the numbers are the point, the PNGs are a convenience.
const shooting = await mkdir(OUT_DIR, { recursive: true }).then(
  () => true,
  (e) => {
    console.log(`No screenshots: ${OUT_DIR} is not writable (${e.code}). Set OUT_DIR.`);
    return false;
  },
);
const browser = await chromium.launch({ executablePath: CHROMIUM_PATH });
const results = [];
let routes = ROUTES_OVERRIDE;
// A lost session is not a finding to print at the end: it means nothing measured after it
// can be trusted, so it ends the run with a message and a non-zero exit.
let stopped = null;

try {
  const session = await signInOnce(browser, BASE);

  if (!routes) {
    const context = await browser.newContext({ storageState: session, locale: 'fr-FR' });
    const page = await context.newPage();
    const discovered = await discoverRoutes(page, BASE, { timeout: CONTENT_TIMEOUT }).catch(
      () => [],
    );
    await context.close();
    routes = [...STATIC_ROUTES, ...discovered];
    console.log(`${discovered.length} address(es) discovered under /comptes:`);
    for (const route of discovered) console.log(`  /${route}`);
    if (!discovered.length) {
      console.log('  NONE: no category, no tab and no account is in this run.');
    }
  }

  for (const vp of WIDTHS) {
    const context = await browser.newContext({
      storageState: session,
      viewport: { width: vp.w, height: vp.h },
      locale: 'fr-FR',
      // Every width in `ALL_WIDTHS` is a phone or a tablet, so every one of them is
      // touched, and a touched context is what reports `(pointer: coarse)`. The 44px
      // floor now asks that query rather than a breakpoint (see `railTab` in ui.tsx),
      // so a context that answers `fine` draws the mouse sizes: at 1024, the width this
      // file itself calls "tablet landscape", the run would measure a page no tablet is
      // ever shown and report its own targets as too small. The cutoff this replaces was
      // `vp.w < 900`, which had no observable effect while the floor followed the width
      // and became a blind spot the moment it stopped.
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();

    // Everything the page complains about, in one list per route.
    //
    // `pageerror` alone was not enough. A stale bundle serves its document with HTTP 200
    // and then fails to import a chunk: the failure arrives as a console error and a
    // request that never landed, and a check that only reads status codes calls the page
    // fine. So all three are collected, and the report prints them next to the route.
    const errors = [];
    const note = (line) => {
      // A repeated console error is one defect, like everything else here.
      if (errors.length < 12 && !errors.includes(line)) errors.push(line);
    };
    page.on('pageerror', (e) => note(`threw: ${String(e).replace(/\s+/g, ' ').slice(0, 140)}`));
    page.on('console', (m) => {
      if (m.type() === 'error') note(`console: ${m.text().replace(/\s+/g, ' ').slice(0, 140)}`);
    });
    page.on('requestfailed', (r) => {
      // A navigation cancels whatever is in flight, and the next page asks again, so an
      // abort is noise. Anything else is a file the browser wanted and did not get.
      const why = r.failure()?.errorText ?? 'unknown';
      if (!why.includes('ERR_ABORTED')) note(`never loaded: ${r.url().slice(-70)} (${why})`);
    });
    page.on('response', (r) => {
      if (r.status() >= 400) note(`HTTP ${r.status()}: ${r.url().slice(-70)}`);
    });

    for (const route of routes) {
      const label = (route || 'dashboard').replace(/\//g, '-');
      try {
        await page.goto(`${BASE}/${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        // The session can go while a run is in flight (a rate limiter, an expired cookie, an
        // API restart), and the app answers that by routing to the sign-in screen. Measuring
        // it would file the login form under this route's name and report no defect, so the
        // run stops here loudly instead of quietly measuring the wrong page.
        if (new URL(page.url()).pathname.startsWith('/connexion')) {
          throw new SessionLost(
            `/${route} @ ${vp.w}px sent the browser to /connexion: the session is gone. ` +
              `Stopping rather than measuring the login form under ${routes.length} route names.`,
          );
        }
        const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
        if (!ready) {
          results.push({ page: label, width: vp.w, unmeasured: why, errors: errors.splice(0) });
          if (shooting) {
            await page.screenshot({ path: join(OUT_DIR, `unmeasured-${label}-${vp.w}.png`) });
          }
          continue;
        }
        // Content is there; charts still animate in.
        await page.waitForLoadState('networkidle').catch(() => {});
        await page.waitForTimeout(600);
        const m = await page.evaluate(measurePage, vp.w);
        results.push({ page: label, width: vp.w, ...m, errors: errors.splice(0) });
        if (shooting && (m.overflows || m.clipped.length || m.outOfFrame.length)) {
          await page.screenshot({ path: join(OUT_DIR, `${label}-${vp.w}.png`), fullPage: true });
        }
      } catch (e) {
        if (e instanceof SessionLost) throw e;
        results.push({ page: label, width: vp.w, failed: String(e).split('\n')[0].slice(0, 120) });
      }
    }
    await context.close();
  }
} catch (e) {
  if (!(e instanceof SessionLost)) throw e;
  stopped = e;
} finally {
  await browser.close();
}

if (stopped) {
  console.error(`\nSTOPPED, nothing reported: ${stopped.message}`);
  process.exit(1);
}

/* ------------------------------------------------------------- the report -- */

/** A defect shared by N pages is a component defect: say it once. */
function byComponent(field, width) {
  const groups = new Map();
  for (const r of results.filter((x) => x.width === width && x[field]?.length)) {
    for (const g of r[field]) {
      if (!groups.has(g.key)) {
        groups.set(g.key, { key: g.key, pages: new Set(), total: 0, example: g.example });
      }
      const e = groups.get(g.key);
      e.pages.add(r.page);
      e.total += g.n;
    }
  }
  return [...groups.values()].sort((a, b) => b.pages.size - a.pages.size || b.total - a.total);
}

const unmeasured = results.filter((r) => r.unmeasured);
const failed = results.filter((r) => r.failed);
const errored = results.filter((r) => r.errors?.length);
const seen = results.length - unmeasured.length - failed.length;

console.log(`\n${results.length} measures: ${routes.length} pages x ${WIDTHS.length} widths`);
console.log(
  `${seen} page(s) actually seen, ${unmeasured.length} never showed content, ` +
    `${failed.length} failed, ${errored.length} complained\n`,
);

// First, because it is the only section that says what this run does NOT know. A page
// listed here is not a clean page: it is a page that was never seen. Its own errors are
// printed under it, because that is usually the whole answer to why it was never seen.
console.log('=== PAGES NEVER MEASURED (their silence proves nothing)');
if (!unmeasured.length && !failed.length) console.log('  none, every page showed content');
for (const r of [...unmeasured, ...failed]) {
  console.log(`  ${r.page} @ ${r.width}px: ${r.unmeasured ?? r.failed}`);
  (r.errors ?? []).forEach((e) => console.log(`      ${e}`));
}

console.log('\n=== HORIZONTAL OVERFLOW');
const over = results.filter((r) => r.overflows);
if (!over.length) console.log('  none, at any width');
for (const r of over) {
  console.log(`  ${r.page} @ ${r.width}px: document is ${r.documentWidth}px wide`);
  if (!r.culprits.length) {
    console.log('      no unclipped element accounts for it');
  }
  r.culprits.forEach((c) => console.log(`      ${c}`));
}

for (const vp of WIDTHS) {
  const frames = byComponent('outOfFrame', vp.w);
  if (!frames.length) continue;
  console.log(`\n=== TEXT OUTSIDE A SCROLLING CARD @ ${vp.w}px`);
  for (const g of frames.slice(0, 10)) {
    console.log(`  ${g.pages.size} page(s), ${g.total} text(s): ${g.example}`);
    console.log(`      ${[...g.pages].slice(0, 6).join(', ')}`);
  }
}

for (const vp of WIDTHS) {
  const clipped = byComponent('clipped', vp.w);
  if (!clipped.length) continue;
  console.log(`\n=== CLIPPED TEXT @ ${vp.w}px`);
  for (const g of clipped.slice(0, 10)) {
    console.log(`  ${g.pages.size} page(s), ${g.total} times: ${g.example}`);
    console.log(`      ${[...g.pages].slice(0, 6).join(', ')}`);
  }
}

const narrow = WIDTHS.find((v) => v.w === 390) ? 390 : WIDTHS[0].w;

console.log(`\n=== TOUCH TARGETS UNDER 44 PX @ ${narrow}px, by component`);
const targets = byComponent('targets', narrow);
if (!targets.length) console.log('  none');
for (const g of targets.slice(0, 12)) {
  console.log(`  ${String(g.total).padStart(4)} times on ${g.pages.size} page(s): ${g.example}`);
}

console.log(`\n=== TEXT UNDER 12 PX @ ${narrow}px, by component`);
const tiny = byComponent('tinyText', narrow);
if (!tiny.length) console.log('  none');
for (const g of tiny.slice(0, 12)) {
  console.log(`  ${String(g.total).padStart(4)} times on ${g.pages.size} page(s): ${g.key}`);
  console.log(`      e.g. ${g.example}`);
}

// What the pages threw, logged as an error, or asked for and did not get. A route can be
// measured and still be listed here: a console error is a fact about the page, not a reason
// to withhold its numbers.
console.log('\n=== WHAT THE PAGES COMPLAINED ABOUT');
if (!errored.length) console.log('  nothing, at any width');
for (const r of errored) {
  console.log(`  ${r.page} @ ${r.width}px${r.unmeasured || r.failed ? ' (never measured)' : ''}`);
  r.errors.forEach((e) => console.log(`      ${e}`));
}

console.log(`\n=== HEIGHT @ ${narrow}px, the longest`);
results
  .filter((r) => r.width === narrow && r.height)
  .sort((a, b) => b.height - a.height)
  .slice(0, 6)
  .forEach((r) => console.log(`  ${String(r.height).padStart(6)} px  ${r.page}`));

if (shooting) console.log(`\nScreenshots of the pages with a finding: ${OUT_DIR}`);
