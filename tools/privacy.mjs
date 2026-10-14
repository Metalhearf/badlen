/**
 * Privacy sweep: every page walked with the amounts switch armed, reading back what is
 * still drawn as a euro amount.
 *
 * The switch exists so the holder can show their screen without showing their money, and
 * the only proof of that is the screen itself. A unit test asserts one figure is masked; it
 * is green on the day a tile is added beside it without the rule. This asks the question of
 * every page at once, which is how the four leaks of 2026-09-20 were found by eye on
 * screenshots, and the two nobody had named were found here.
 *
 * This is NOT part of `pnpm test`. It needs a live instance and a browser. See
 * tools/README.md.
 *
 * ## What counts as an amount
 *
 * `maskAmountsIn`, the shared function `MoneyText` itself calls, derived from the very
 * formatter that wrote the figure. Nothing here describes an amount: a pattern written for
 * one language matches nothing in the other, and the sweep would then report a clean page
 * in English for ever.
 *
 * ## Why the findings come in two sections
 *
 * Not every euro on screen is the reader's. The calculators take figures the reader types
 * into them, the course and the glossary quote published ceilings, and the palette preview
 * draws an invented fortune. Masking those would empty the pages of their meaning and buy
 * no privacy at all, so a sweep that reported them beside a real leak would be a sweep
 * nobody reads to the end.
 *
 * What tells the two apart is the page itself, and not a list in here that would stop
 * following: a page already drawing `maskedEur()` somewhere has taken the switch into
 * account, so a figure it leaves in clear is the inconsistency the eye catches first. The
 * rest is printed under its own heading, as something to read rather than to fix.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { maskAmountsIn, maskedEur } from '../packages/shared/dist/index.js';
import {
  chromium,
  discoverRoutes,
  openRoute,
  routesFromEnv,
  SessionLost,
  signInOnce,
  STATIC_ROUTES,
  waitForContent,
  waitForStillness,
} from './lib/badlen-page.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The instance to measure. Always an address given from outside; never one in here. */
const BASE = (process.env.BASE ?? 'http://localhost:5173').replace(/\/$/, '');
/** Where the screenshot of a page with a finding lands. Git ignores the default. */
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'privacy-out');
/** Unset means "the browser Playwright installed for itself", which is what the image has. */
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
const CONTENT_TIMEOUT = Number(process.env.CONTENT_TIMEOUT ?? 20_000);
/** The browser is told to be French, so the amounts it draws are the French shape. */
const LOCALE = 'fr';

/** Every visible leaf text and every SVG label, which is where a chart writes its own. */
function readTexts() {
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const signature = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 3; n = n.parentElement) {
      const classes = typeof n.className === 'string' ? n.className.trim().split(/\s+/) : [];
      parts.unshift(
        n.tagName.toLowerCase() +
          classes
            .slice(0, 2)
            .map((c) => `.${c}`)
            .join(''),
      );
    }
    return parts.join(' > ');
  };
  const texts = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length > 0 || !shown(el)) continue;
    const text = (el.textContent ?? '').trim();
    if (text) texts.push({ text, where: signature(el) });
  }
  return texts;
}

const browser = await chromium.launch({ executablePath: CHROMIUM_PATH });
const results = [];
let stopped = null;

try {
  const storageState = await signInOnce(browser, BASE);
  const context = await browser.newContext({
    locale: 'fr-FR',
    storageState,
    viewport: { width: 1440, height: 1000 },
  });
  // The switch, armed before the first paint rather than clicked: the preferences module
  // seeds itself from this cache synchronously, and the server's answer only overwrites
  // the keys it actually holds, so a reader who never set this one keeps what is here.
  await context.addInitScript(() => {
    try {
      localStorage.setItem('badlen:pref:hideAmounts', 'true');
    } catch {
      // A browser refusing site data: the run below reports every page as leaking, which
      // is the truth about a browser the switch cannot be stored in.
    }
  });
  const page = await context.newPage();
  const routes = routesFromEnv(process.env.ROUTES) ?? [
    ...STATIC_ROUTES,
    ...(await discoverRoutes(page, BASE)),
  ];
  await mkdir(OUT_DIR, { recursive: true });

  for (const route of routes) {
    const label = (route || 'dashboard').replace(/\//g, '-');
    try {
      await openRoute(page, BASE, route, {
        refusing: `measuring the login form under ${routes.length} route names`,
      });
      const { ready, why } = await waitForContent(page, CONTENT_TIMEOUT);
      if (!ready) {
        results.push({ page: label, unmeasured: why });
        continue;
      }
      await waitForStillness(page);
      const texts = await page.evaluate(readTexts);
      // The mask itself is dropped before the question is asked: it carries the currency
      // sign, and a sentence holding one masked amount and one in clear must still answer.
      const stripped = texts.map((t) => ({ ...t, text: t.text.replaceAll(maskedEur(LOCALE), '') }));
      const found = stripped.filter(({ text }) => maskAmountsIn(text, LOCALE) !== text);
      const masking = texts.some(({ text }) => text.includes(maskedEur(LOCALE)));
      results.push({ page: label, found, masking });
      if (found.length) {
        await page.screenshot({ path: join(OUT_DIR, `${label}.png`), fullPage: true });
      }
    } catch (e) {
      if (e instanceof SessionLost) throw e;
      results.push({ page: label, failed: String(e).split('\n')[0].slice(0, 120) });
    }
  }
  await context.close();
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

/* ------------------------------------------------------------- the report, */

const unseen = results.filter((r) => r.unmeasured || r.failed);
const leaking = results.filter((r) => r.found?.length);

console.log(`\n${results.length} page(s) walked with the switch on, ${unseen.length} never seen`);

// First, because it is the only section that says what this run does NOT know. A page
// listed here is not a page without a leak: it is a page that was never seen.
console.log('\n=== PAGES NEVER SEEN (their silence proves nothing)');
if (!unseen.length) console.log('  none, every page showed content');
for (const r of unseen) console.log(`  ${r.page}: ${r.unmeasured ?? r.failed}`);

for (const [heading, masking] of [
  ['AMOUNTS IN CLEAR ON A PAGE THAT MASKS ELSEWHERE', true],
  ['AMOUNTS IN CLEAR ON A PAGE THAT MASKS NOTHING (read, do not assume)', false],
]) {
  const section = leaking.filter((r) => r.masking === masking);
  console.log(`\n=== ${heading}`);
  if (!section.length) console.log('  none');
  for (const r of section) {
    console.log(`  ${r.page}, ${r.found.length} text(s)`);
    for (const { text, where } of r.found.slice(0, 8)) {
      console.log(`      ${JSON.stringify(text.slice(0, 110))}`);
      console.log(`        ${where}`);
    }
  }
}

if (leaking.length) console.log(`\nScreenshots of the pages with a finding: ${OUT_DIR}`);
