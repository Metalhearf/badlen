/**
 * Touch-target sweep for the two static sites, the documentation and the front page: every
 * page of the sitemap `BASE` serves, on a finger.
 *
 * The site's half of `tools/touch.mjs`, as `docs-contrast.mjs` is of `contrast.mjs`: no
 * session, no overlays, static pages. The measure itself is `lib/touch-measure.mjs`, the
 * same one the application is held to, against the same 36px floor under `pointer: coarse`.
 * A link inside a sentence is exempt there, as WCAG 2.5.8 allows; everything else counts.
 *
 * Exits 1 when a target is under the floor, so it can stand as the site's guard. This is
 * NOT part of `pnpm test`: it needs a built site being served, and a browser. See
 * tools/README.md.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './lib/badlen-page.mjs';
import { measureTargets } from './lib/touch-measure.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const BASE = (process.env.BASE ?? 'http://localhost:4321').replace(/\/$/, '');
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'touch-out');
const CHROMIUM_PATH = process.env.CHROMIUM_PATH ?? undefined;
const FLOOR = Number(process.env.FLOOR ?? 36);
/** The phone widths the design pass measured; the site is a column below 50rem anyway. */
const WIDTHS = (process.env.WIDTHS ?? '390,360,320').split(',').map(Number);

/** Every page the site publishes, read off its own sitemap unless ROUTES names some. */
async function routes() {
  // Written whole, leading slash included: `/` is a page of its own here.
  if (process.env.ROUTES) return process.env.ROUTES.split(',').map((r) => r.trim());
  const xml = await (await fetch(`${BASE}/sitemap-0.xml`)).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  if (!paths.length) throw new Error(`${BASE}/sitemap-0.xml lists no page; is the site built?`);
  return paths;
}

const pages = await routes();
const browser = await chromium.launch({ executablePath: CHROMIUM_PATH });
const results = [];
try {
  for (const width of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      // What turns `pointer: coarse` on; without it every floor in the site is inert.
      hasTouch: true,
    });
    const page = await context.newPage();
    for (const [i, route] of pages.entries()) {
      await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 30_000 });
      if (i === 0 && !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) {
        throw new Error(`(pointer: coarse) does not match at ${width}px. Refusing to measure.`);
      }
      // A closed disclosure draws nothing, and its links are targets the moment it opens.
      await page.evaluate(() => {
        for (const d of document.querySelectorAll('.sl-markdown-content details')) d.open = true;
      });
      const m = await page.evaluate(measureTargets, [FLOOR, false]);
      results.push({ route, width, ...m });
      process.stdout.write(
        `[${width} ${i + 1}/${pages.length}] ${route}: ${m.targets} target(s), ` +
          `${m.small.length} under ${FLOOR}px\n`,
      );
    }
    await context.close();
  }
} finally {
  await browser.close();
}

/** One component too small on forty pages is one defect, not forty. */
const groups = new Map();
for (const r of results) {
  for (const s of r.small) {
    const g = groups.get(s.signature) ?? { ...s, n: 0, routes: new Set(), widths: new Set() };
    g.n += 1;
    g.routes.add(r.route);
    g.widths.add(r.width);
    g.width = Math.min(g.width, s.width);
    g.height = Math.min(g.height, s.height);
    groups.set(s.signature, g);
  }
}
const small = [...groups.values()].sort((a, b) => b.n - a.n);
const total = (key) => results.reduce((n, r) => n + r[key], 0);
const failing = small.reduce((n, g) => n + g.n, 0);

console.log(`\nTOUCH-TARGET SWEEP of ${BASE}, floor ${FLOOR}px, on a coarse pointer\n`);
for (const g of small) {
  console.log(`  ${g.signature} — ${g.width} x ${g.height} px, ${g.n} target(s)`);
  console.log(
    `      ${g.routes.size} page(s) at ${[...g.widths].join(', ')}px: ` +
      `${[...g.routes].slice(0, 4).join(', ')}${g.routes.size > 4 ? ', …' : ''}`,
  );
  console.log(`      « ${g.sample} »`);
}
console.log(
  `\n${pages.length} page(s) at ${WIDTHS.length} width(s): ${total('targets')} target(s) ` +
    `measured, ${failing} under ${FLOOR}px in ${small.length} component(s). Left out as ` +
    `inline in a sentence: ${results.reduce((n, r) => n + r.exempt.inline, 0)}.`,
);

await mkdir(OUT_DIR, { recursive: true });
await writeFile(
  join(OUT_DIR, 'docs-touch.json'),
  JSON.stringify({ base: BASE, floor: FLOOR, results }, null, 2),
);
if (failing) process.exitCode = 1;
