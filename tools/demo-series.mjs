/**
 * The wealth curve the front page draws, frozen into a file.
 *
 * `docs/` is a static site and the panel in its first screen is a product shot that has to
 * be true. Two ways of getting there were weighed: calling `buildDemoModel()` from the
 * Astro frontmatter, which re-anchors the figures to the day of each build, and this one.
 * The maintainer picked this one, and the reason is the matching: the live demonstration
 * at demo.badlen.fr re-anchors itself daily too, so a site built from the model would
 * agree with it on the day of the build and quietly disagree on every day after. A frozen
 * set has no such claim to keep -- it is one household, read on one day, and it says which
 * day.
 *
 * It also cuts the build's only link to `apps/api/`: the site reads the JSON and nothing
 * else.
 *
 * ## When to run it again
 *
 *   pnpm demo-series
 *
 * When `apps/api/src/demo/demo-model.ts` changes shape -- a category added, a holding
 * added, the history lengthened -- or when the figures on the front page should be a
 * younger household than the one in the file. Never on a schedule: a diff of 366 points
 * for no reader-visible reason is a diff nobody reads. `ANCHOR=2026-10-13` pins the day
 * the household is read on; without it, today.
 *
 * ## What it writes
 *
 * One year of daily points, which is the window the application's own card opens on, each
 * carrying the net worth and what each asset category was worth that day. Plus the three
 * figures the card's header prints and the words around them, formatted by
 * `@badlen/shared` in both languages, so the site holds no formatting rule of its own and
 * cannot punctuate an amount differently from the product.
 *
 * Every number in it is the product's: `buildDemoModel` for the household,
 * `categoriesHoldingAssets` for which categories earn a band, `computeWindowChange` for
 * the variation, `CATEGORY_COLOR` for the hue each band is drawn in.
 */
import { createRequire, registerHooks } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';

/**
 * Node strips the types off a `.ts` file on its own and stops at the first extensionless
 * relative import, which is how this repository's TypeScript is written throughout. The
 * hook adds the extension back; it is the whole of what this script needs to read the
 * application's own modules rather than a copy of them.
 */
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier)) {
      return next(`${specifier}.ts`, context);
    }
    return next(specifier, context);
  },
});

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'docs/src/components/vitrine/demo-series.json');

const { buildDemoModel } = await import(join(ROOT, 'apps/api/src/demo/demo-model.ts'));
const { categoriesHoldingAssets } = await import(
  join(ROOT, 'apps/api/src/accounts/snapshot-breakdown.ts')
);
const { CATEGORY_COLOR } = await import(join(ROOT, 'apps/web/src/lib/assetClasses.ts'));
// A script outside the workspaces reaches a workspace's dependency through a `require`
// rooted in that workspace, which is how `edge-fixtures` and `roundtrip` reach theirs.
const {
  BCP47,
  categoryLabel,
  computeWindowChange,
  formatEur,
  formatPct,
  windowLabelLong,
  windowStart,
} = await import(createRequire(join(ROOT, 'apps/api/package.json')).resolve('@badlen/shared'));

/** The window the application's wealth card opens on. */
const WINDOW = '1y';
const LANGS = ['en', 'fr'];

const anchor = process.env.ANCHOR ? new Date(`${process.env.ANCHOR}T00:00:00Z`) : new Date();
if (Number.isNaN(anchor.getTime())) {
  console.error(`ANCHOR is not a date: ${process.env.ANCHOR}`);
  process.exit(1);
}

const ymd = (d) => d.toISOString().slice(0, 10);
const cents = (n) => Math.round(n * 100) / 100;

const model = buildDemoModel(anchor);
const from = ymd(windowStart(anchor, WINDOW));
const points = model.snapshots.filter((s) => ymd(s.date) >= from);

/**
 * The bands, in the order the application stacks them: heaviest at the bottom, so the base
 * of the stack is its steadiest part (`NetWorthStack.stackOrder`). Which categories earn
 * one at all is the API's rule, not a list written here -- a category that is only ever a
 * debt or a zero is the gap between the stack and the line, never a band of its own.
 */
const last = points[points.length - 1];
const bands = categoriesHoldingAssets(points)
  .sort((a, b) => (last.byCat[b] ?? 0) - (last.byCat[a] ?? 0))
  .map((key) => ({
    key,
    color: CATEGORY_COLOR[key],
    label: Object.fromEntries(LANGS.map((lang) => [lang, categoryLabel(key, lang)])),
    latest: cents(last.byCat[key] ?? 0),
    // What the legend prints: the share of the gross wealth and the amount, in whole
    // euros, exactly as `NetWorthStack.StackLegend` prints them.
    share: Object.fromEntries(
      LANGS.map((lang) => [
        lang,
        formatPct(((last.byCat[key] ?? 0) / last.gross) * 100, { decimals: 1, locale: lang }),
      ]),
    ),
    amount: Object.fromEntries(
      LANGS.map((lang) => [lang, formatEur(last.byCat[key] ?? 0, { decimals: 0, locale: lang })]),
    ),
  }));

/**
 * No flows handed in, so this is the plain move of the value rather than a Modified Dietz
 * return. The product shows exactly that for a holder whose deposits it cannot date, and
 * reconstructing the demonstration household's would mean seeding a database.
 */
const change = computeWindowChange(
  points.map((p) => ({ date: p.date, value: p.net })),
  WINDOW,
  anchor,
);
const changeAbs = Number(change.abs);

/**
 * A graduation a reader recognises, over a range that is the data's and never zero's.
 *
 * The application frames its wealth curve on what is drawn on it rather than on the origin
 * (`NetWorthChartCard`, the `domain` of its y-axis, and the measurement that settled it),
 * and recharts then widens that range to its own round steps. This is that second half: the
 * step is raised through the round multiples of a power of ten until the axis carries no
 * more than the five labels recharts asks for by default.
 *
 * Five and the sixth factor are not a taste: on the demonstration household they are what
 * reproduces the axis the application actually draws -- 180 k € to 420 k € in steps of
 * 60 k, which is what `docs/showcase/fr/dashboard-valeur.webp` was photographed showing.
 */
function niceAxis(min, max, maxTicks = 5) {
  const span = max - min || Math.abs(max) || 1;
  const base = 10 ** Math.floor(Math.log10(span / maxTicks));
  let step = base;
  for (const factor of [1, 2, 2.5, 5, 6, 10, 20, 25, 50, 60, 100]) {
    step = base * factor;
    if (Math.ceil(max / step) - Math.floor(min / step) + 1 <= maxTicks) break;
  }
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return {
    domain: [lo, hi],
    ticks: ticks.map((v) => ({
      v,
      label: Object.fromEntries(
        LANGS.map((lang) => [lang, formatEur(v, { compact: true, locale: lang })]),
      ),
    })),
  };
}

/** The lowest and the highest line the stacked view draws: every band's top edge, and the
 * net curve running below them by the debts (`NetWorthStack.stackSpan`). */
const stackSpan = points.reduce(
  ([lo, hi], p) => {
    let edge = 0;
    let bottom = Math.min(lo, p.net);
    let top = Math.max(hi, p.net);
    for (const band of bands) {
      edge += p.byCat[band.key] ?? 0;
      bottom = Math.min(bottom, edge);
      top = Math.max(top, edge);
    }
    return [bottom, top];
  },
  [Infinity, -Infinity],
);

const nets = points.map((p) => p.net);
/** Six marks across the year, evenly spaced, written the way the application writes a
 * tick on this axis: the day and the short month, in the reader's own language. */
const xTicks = Array.from({ length: 6 }, (_, i) => {
  const index = Math.round(((i + 1) * (points.length - 1)) / 6);
  const point = points[index];
  return {
    at: Math.round((index / (points.length - 1)) * 1000) / 10,
    label: Object.fromEntries(
      LANGS.map((lang) => [
        lang,
        new Intl.DateTimeFormat(BCP47[lang], {
          day: '2-digit',
          month: 'short',
          timeZone: 'UTC',
        }).format(point.date),
      ]),
    ),
  };
});

const data = {
  // Written down so the page can date what it shows, and so a reader of this file knows
  // what moves when it is regenerated.
  anchor: ymd(anchor),
  generator: 'tools/demo-series.mjs',
  window: {
    key: WINDOW,
    label: Object.fromEntries(LANGS.map((lang) => [lang, windowLabelLong(WINDOW, lang)])),
  },
  headline: Object.fromEntries(
    LANGS.map((lang) => [
      lang,
      {
        value: formatEur(last.net, { locale: lang }),
        change: `${changeAbs > 0 ? '+' : ''}${formatEur(changeAbs, { decimals: 2, locale: lang })}`,
        pct: formatPct(change.pct, { decimals: 2, sign: true, locale: lang }),
        // The total's own row in the legend, in whole euros like every band beside it.
        total: formatEur(last.net, { decimals: 0, locale: lang }),
      },
    ]),
  ),
  gross: cents(last.gross),
  net: cents(last.net),
  // One axis per view, because each frames what it draws: the line view on the net worth
  // alone, the stacked one on every band edge and the line under them.
  axes: {
    line: niceAxis(Math.min(...nets), Math.max(...nets)),
    stack: niceAxis(stackSpan[0], stackSpan[1]),
    x: xTicks,
  },
  bands,
  // `parts` follows `bands`, so a point is one date and seven numbers rather than a map
  // repeating six keys three hundred and sixty-six times.
  points: points.map((p) => ({
    date: ymd(p.date),
    net: cents(p.net),
    parts: bands.map((b) => cents(p.byCat[b.key] ?? 0)),
  })),
};

// The one claim this file makes that nothing downstream can check: the bands add up to the
// gross wealth, and the line under them is that gross less the debts. A stack that does
// not add up to its own total is the one thing the drawing may not do in silence.
for (const point of data.points) {
  const stacked = point.parts.reduce((a, b) => a + b, 0);
  if (stacked < point.net) {
    console.error(`${point.date}: the stack (${stacked}) runs under the net line (${point.net}).`);
    process.exit(1);
  }
}
if (Math.abs(data.bands.reduce((a, b) => a + b.latest, 0) - data.gross) > 0.01) {
  console.error('the bands do not add up to the gross wealth on the last point.');
  process.exit(1);
}
// And the two axes: the page places a tick by where it falls inside the domain, so a tick
// outside one would be drawn off the chart.
for (const [name, axis] of Object.entries({ line: data.axes.line, stack: data.axes.stack })) {
  const [lo, hi] = axis.domain;
  const outside = axis.ticks.filter((t) => t.v < lo || t.v > hi);
  if (hi <= lo || outside.length > 0) {
    console.error(`the ${name} axis does not hold its own ticks: ${JSON.stringify(axis.domain)}.`);
    process.exit(1);
  }
}

const json = await format(JSON.stringify(data), {
  ...(await resolveConfig(OUT)),
  parser: 'json',
});
writeFileSync(OUT, json);
console.log(
  `${OUT}\n${data.points.length} points from ${data.points[0].date} to ${data.anchor}, ` +
    `${data.bands.length} bands, ${(json.length / 1024).toFixed(1)} kB`,
);
