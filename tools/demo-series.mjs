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
 * Two files. `demo-series.json` is the first screen's wealth card: one year of daily
 * points, which is the window the application's own card opens on, each carrying the net
 * worth and what each asset category was worth that day, plus the three figures the card's
 * header prints and the words around them. `demo-panels.json` is the panels under it, one
 * key per panel, each holding what that panel prints and nothing more.
 *
 * Every sentence in both is formatted by `@badlen/shared` in both languages, so the site
 * holds no formatting rule of its own and cannot punctuate an amount differently from the
 * product.
 *
 * ## Where the two halves read the same word
 *
 * A handful of the strings in `demo-panels.json` are byte-identical in `en` and `fr`, and
 * none of them is a missing translation. Some are words the product's own locale files
 * spell the same way in both -- `Central`, `Gains`, `TWR`, `Sharpe`, `{{count}} points`,
 * and `Budget`, which is one of the five labels `budget-math.ts` invents. Some are
 * category names the seeded tree spells the same way in both, `Parking` and `Taxis`
 * among them.
 *
 * The budget's counterparties are no longer among them: `demo-transactions.ts` names
 * every operation of the ledger in both languages, and the seeding writes one of them, so
 * each half here is the statement an account seeded in that language carries.
 *
 * The category names themselves are no longer among them. `default-taxonomy.ts` names
 * every node in both languages and the seeding writes one of them, so each half here is
 * the tree an account seeded in that language carries. A category is still shown in
 * whatever language it was created in and never retranslated: that rule did not move,
 * the tree simply has two languages to be created in now.
 *
 * Every number in it is the product's: `buildDemoModel` for the household,
 * `categoriesHoldingAssets` for which categories earn a band, `computeWindowChange` for
 * the variation, `CATEGORY_COLOR` for the hue each band is drawn in. The household is the
 * product's with one holding taken out of it, which `dropScpi` says the reason for.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import ts from 'typescript';
import { readTypeScriptSources } from './lib/typescript-sources.mjs';

readTypeScriptSources();

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'docs/src/components/vitrine/demo-series.json');
const OUT_PANELS = join(ROOT, 'docs/src/components/vitrine/demo-panels.json');

const { buildDemoModel } = await import(join(ROOT, 'apps/api/src/demo/demo-model.ts'));
const { categoriesHoldingAssets } = await import(
  join(ROOT, 'apps/api/src/accounts/snapshot-breakdown.ts')
);
const { CATEGORY_COLOR, colourNodes } = await import(
  join(ROOT, 'apps/web/src/lib/assetClasses.ts')
);
// The pockets of the wealth screen, read from the application rather than restated here,
// the shade each wears on the inner ring included.
const { POCKET_OF, WEALTH_POCKETS, pocketShade } = await import(
  join(ROOT, 'apps/web/src/lib/wealthScreen.ts')
);
const { PEA_CASH_NOW, SCPI_NOW } = await import(join(ROOT, 'apps/api/src/demo/demo-model.ts'));
// The arithmetic of the performance page, in the module it was lifted into so this script
// and the Nest service could share it rather than each hold a copy of a Modified Dietz.
const { DEFAULT_RISK_FREE_PCT, annualTable, datedFlows, derivedMeasures, lastPerMonth, monthGrid } =
  await import(join(ROOT, 'apps/api/src/analytics/perf-math.ts'));
// And the budget's, which took the same route out of `budget.service.ts`.
const { budgetFlow, computePeriod } = await import(
  join(ROOT, 'apps/api/src/budget/budget-math.ts')
);
const { DEFAULT_TAXONOMY, isNonExpense } = await import(
  join(ROOT, 'apps/api/src/categories/default-taxonomy.ts')
);
const { demoTransactions } = await import(join(ROOT, 'apps/api/src/demo/demo-transactions.ts'));
// A script outside the workspaces reaches a workspace's dependency through a `require`
// rooted in that workspace, which is how `edge-fixtures` and `roundtrip` reach theirs.
const requireFromApi = createRequire(join(ROOT, 'apps/api/package.json'));
const { Decimal } = requireFromApi('decimal.js');
const {
  BCP47,
  DEFAULT_GROWTH_RATE_PCT,
  EQUITY_REAL_RETURN_PCT,
  accountCategoryOf,
  categoryLabel,
  compareCategories,
  computeWindowChange,
  formatEur,
  formatNumber,
  formatPct,
  realToNominalPct,
  windowLabelLong,
  windowStart,
} = await import(requireFromApi.resolve('@badlen/shared'));

/** The window the application's wealth card opens on. */
const WINDOW = '1y';
const LANGS = ['en', 'fr'];

/**
 * The words the application prints around a figure, read out of its own locale files.
 *
 * i18next interpolation and its `_one`/`_other` plural suffixes, which is all these
 * sentences use. Anything cleverer belongs in the application, not here.
 */
const locales = Object.fromEntries(
  LANGS.map((lang) => [
    lang,
    (ns) => JSON.parse(readFileSync(join(ROOT, `apps/web/src/i18n/locales/${lang}/${ns}.json`))),
  ]),
);
const say = (ns, path, lang, vars = {}) => {
  const file = locales[lang](ns);
  // A flat key with dots in it first: `pages.json` writes `budget.cashflow` whole, where
  // `wealth.json` nests the same shape of path.
  let node = file[path];
  if (node === undefined) {
    node = file;
    for (const step of path.split('.')) node = node?.[step];
  }
  if (typeof node !== 'string') throw new Error(`${ns}:${path} is not in the ${lang} locale.`);
  return node.replace(/{{(\w+)}}/g, (_m, key) => vars[key]);
};
/** The same key with i18next's plural suffix picked, since these files carry both forms. */
const plural = (ns, path, lang, count) =>
  say(ns, `${path}_${count === 1 ? 'one' : 'other'}`, lang, { count });
const both = (fn) => Object.fromEntries(LANGS.map((lang) => [lang, fn(lang)]));

const anchor = process.env.ANCHOR ? new Date(`${process.env.ANCHOR}T00:00:00Z`) : new Date();
if (Number.isNaN(anchor.getTime())) {
  console.error(`ANCHOR is not a date: ${process.env.ANCHOR}`);
  process.exit(1);
}

const ymd = (d) => d.toISOString().slice(0, 10);
const cents = (n) => Math.round(n * 100) / 100;

/**
 * The one figure of this set that is not the product's household: it holds no SCPI.
 *
 * The first screen prints the wealth cards beside the history, and the two file that
 * holding apart -- `accountCategoryOf` calls it paper real estate, `storedCategoryOf`
 * calls it bricks -- so the same thousand euros made the cards read 284 000 EUR of
 * property under a band reading 285 000. Both were right, and agreeing would have made
 * one of them lie. Badlen keeps the category and the running demonstration keeps its
 * SCPI; this set drops it, and the two figures meet on the product's own arithmetic.
 */
function dropScpi() {
  let removed = 0;
  for (const point of model.snapshots) {
    const bricks = model.house.value(point.age) + model.studio.value(point.age);
    removed = point.byCat.immobilier - bricks;
    point.byCat.immobilier = bricks;
    point.gross -= removed;
    point.net -= removed;
  }
  if (Math.abs(removed - SCPI_NOW) > 0.01) {
    throw new Error(
      `dropping the SCPI took ${removed} EUR off today's property rather than ${SCPI_NOW}: ` +
        '`immobilier` is no longer the two walls and the SCPI, so this is taking out ' +
        'something else as well.',
    );
  }
}

const model = buildDemoModel(anchor);
dropScpi();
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
 * Five and the sixth factor are not a taste: on the product's own household they are what
 * reproduces the axis the application actually draws -- 180 k€ to 420 k€ in steps of
 * 60 k, which is the axis the application was photographed drawing before this panel
 * replaced the photograph. This set, a SCPI lighter, lands on 200 k€ to 400 k€ in steps
 * of 50 k.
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
  /**
   * The tag each language's figures are punctuated with, so the one amount the site
   * formats in the browser -- the hover bubble's, which cannot be written down three
   * thousand times -- asks `Intl` the same question `formatEur` asks it here.
   */
  bcp47: Object.fromEntries(LANGS.map((lang) => [lang, BCP47[lang]])),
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
  /** The row the hover bubble ends on where the stack stands above the net line. */
  debts: both((lang) => say('wealth', 'netWorth.stack.debts', lang)),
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

/* ---- The panels under the first screen ------------------------------------------- */

/**
 * The thirteen accounts of the demonstration, read out of the seeding service's source.
 *
 * Only their count per category is wanted, and the service that creates them is a Nest
 * provider with a database behind it. So the `acc(name, type, …)` calls are read as
 * syntax -- a prefix grep over that file would count a mention in a comment as an account.
 */
function demoAccounts() {
  const source = join(ROOT, 'apps/api/src/demo/demo-seed.service.ts');
  const tree = ts.createSourceFile(
    source,
    readFileSync(source, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const accounts = [];
  (function walk(node) {
    if (ts.isCallExpression(node) && node.expression.getText() === 'acc') {
      const [, type, extra] = node.arguments;
      let realEstateKind = null;
      if (extra && ts.isObjectLiteralExpression(extra)) {
        for (const property of extra.properties) {
          if (
            ts.isPropertyAssignment(property) &&
            property.name.getText() === 'realEstateKind' &&
            ts.isStringLiteral(property.initializer)
          ) {
            realEstateKind = property.initializer.text;
          }
        }
      }
      accounts.push({ category: accountCategoryOf({ type: type.text, realEstateKind }) });
    }
    node.forEachChild(walk);
  })(tree);
  if (accounts.length < 10) {
    throw new Error(
      `${source} no longer creates its accounts through an \`acc(name, type)\` call: ` +
        `${accounts.length} found. The wealth panel counts the accounts of each category.`,
    );
  }
  return accounts;
}

/**
 * The wealth screen, as `WealthOverview.tsx` draws it: the net worth, the double ring of
 * the pockets and their families under it, and the statement of those families with a
 * bar on every row.
 *
 * The totals are the last snapshot's, and this screen splits them with
 * `accountCategoryOf` where the history stores them under `storedCategoryOf`. The SCPI
 * was the one holding the two filed apart, and `dropScpi` has taken it out of this set.
 *
 * The pockets are read from the application's own table rather than copied: it is a
 * product decision, and a second copy of it on the marketing site would drift the day
 * somebody moves a line of the first.
 */
function wealthPanel() {
  const byCategory = { ...last.byCat };
  const counts = {};
  for (const account of demoAccounts())
    counts[account.category] = (counts[account.category] ?? 0) + 1;

  const assets = Object.entries(byCategory)
    .filter(([, total]) => total > 0)
    .sort(([a], [b]) => compareCategories(a, b));
  const assetTotal = assets.reduce((sum, [, total]) => sum + total, 0);
  if (Math.abs(assetTotal - last.gross) > 0.01) {
    throw new Error('the categories of the wealth screen do not add up to the gross wealth.');
  }

  const family = (key, total) => ({
    key,
    color: CATEGORY_COLOR[key] ?? 'var(--c-other)',
    share: cents((total / assetTotal) * 100),
    label: both((lang) => categoryLabel(key, lang)),
    amount: both((lang) => formatEur(total, { locale: lang })),
    compact: both((lang) => formatEur(total, { compact: true, locale: lang })),
    count: counts[key] ?? 0,
    accounts: both((lang) => plural('wealth', 'accounts.accountCount', lang, counts[key] ?? 0)),
    // Whole percent except under one, where a whole percent would call a family nothing.
    pct: both((lang) =>
      formatPct((total / assetTotal) * 100, {
        decimals: (total / assetTotal) * 100 < 1 ? 1 : 0,
        locale: lang,
      }),
    ),
  });

  let seen = 0;
  const pockets = WEALTH_POCKETS.map((key) => {
    const own = assets
      .filter(([category]) => POCKET_OF[category] === key)
      .sort(([, a], [, b]) => b - a);
    const total = own.reduce((sum, [, value]) => sum + value, 0);
    return {
      key,
      shade: pocketShade(key),
      label: both((lang) => say('wealth', `accounts.pocket.${key}`, lang)),
      hint: both((lang) => say('wealth', `accounts.pocket.${key}Hint`, lang)),
      amount: both((lang) => formatEur(total, { locale: lang })),
      compact: both((lang) => formatEur(total, { compact: true, locale: lang })),
      familyCount: both((lang) => plural('wealth', 'accounts.familyCount', lang, own.length)),
      pct: both((lang) => formatPct((total / assetTotal) * 100, { decimals: 0, locale: lang })),
      families: own.map(([category, value]) => {
        seen += (value / assetTotal) * 100;
        const cumulative = seen;
        return {
          ...family(category, value),
          cumulative: both((lang) => formatPct(cumulative, { decimals: 1, locale: lang })),
        };
      }),
    };
  }).filter((pocket) => pocket.families.length > 0);

  const debts = last.gross - last.net;
  return {
    net: {
      label: both((lang) => say('wealth', 'accounts.net.title', lang)),
      amount: both((lang) => formatEur(last.net, { locale: lang })),
      // The two lines under the figure: what is owned, then what is owed with its sign.
      assets: {
        label: both((lang) => say('wealth', 'allocation.assets', lang)),
        amount: both((lang) => formatEur(last.gross, { locale: lang })),
      },
      debts: {
        // shortcut: the app has no plain "Dettes" key yet, read it from there once it lands.
        label: { en: 'Debts', fr: 'Dettes' },
        amount: both((lang) => formatEur(-debts, { locale: lang })),
      },
    },
    columns: both((lang) => ({
      family: say('wealth', 'accounts.ledger.colFamily', lang),
      value: say('wealth', 'accounts.ledger.colValue', lang),
      share: say('wealth', 'accounts.ledger.colShare', lang),
      cumulative: say('wealth', 'accounts.ledger.colCumulative', lang),
    })),
    total: {
      label: both((lang) => say('wealth', 'accounts.ledger.total', lang)),
      amount: both((lang) => formatEur(assetTotal, { locale: lang })),
      pct: both((lang) => formatPct(100, { decimals: 0, locale: lang })),
    },
    // The centre of the ring, as `WealthRing.tsx` writes it.
    ring: {
      label: both((lang) => say('wealth', 'allocation.assets', lang)),
      amount: both((lang) => formatEur(assetTotal, { compact: true, locale: lang })),
    },
    pockets,
  };
}

/**
 * The calculators of `/outils`, in the rail's own order, read out of the registry's source.
 *
 * Read as syntax for the reason `demoAccounts` is: the registry is a `.tsx` that imports
 * eleven React components, and what is wanted from it is eleven slugs and the family each
 * is filed under.
 */
function toolRail() {
  const source = join(ROOT, 'apps/web/src/components/tools/registry.tsx');
  const tree = ts.createSourceFile(
    source,
    readFileSync(source, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const read = (name) => {
    const declaration = tree.statements
      .flatMap((statement) => statement.declarationList?.declarations ?? [])
      .find((d) => d.name.getText() === name);
    return declaration?.initializer?.elements ?? [];
  };
  const field = (literal, key) => {
    const found = literal.properties.find((p) => p.name?.getText() === key);
    return found?.initializer;
  };
  const families = read('TOOL_FAMILIES').map((entry) => ({
    key: field(entry, 'key').text,
    labelKey: field(entry, 'labelKey').text,
  }));
  const tools = read('TOOLS').map((entry) => ({
    slug: field(entry, 'slug').text,
    labelKey: field(entry, 'labelKey').text,
    family: field(entry, 'family').text,
  }));
  if (families.length === 0 || tools.length === 0) {
    throw new Error(`${source} no longer declares TOOL_FAMILIES and TOOLS as array literals.`);
  }
  return families.map((family) => ({
    label: both((lang) => say('tools', family.labelKey, lang)),
    tools: tools
      .filter((tool) => tool.family === family.key)
      .map((tool) => ({
        slug: tool.slug,
        label: both((lang) => say('tools', tool.labelKey, lang)),
      })),
  }));
}

/**
 * The compound-interest calculator on the figures it opens on.
 *
 * The arithmetic is `CompoundInterest.tsx`'s `project()`, which is four lines and cannot
 * be imported out of a `.tsx` that pulls in React and recharts. The rate is not written
 * here either: it is the nominal that produces the application's own real equity return,
 * the same call that component makes.
 */
function compoundInterest() {
  const initial = 10_000;
  const monthly = 100;
  const years = 20;
  const rate = realToNominalPct(EQUITY_REAL_RETURN_PCT);

  const r = rate / 100;
  const rm = (1 + r) ** (1 / 12) - 1;
  const points = Array.from({ length: years + 1 }, (_at, k) => {
    const months = k * 12;
    const value = initial * (1 + r) ** k + monthly * (((1 + rm) ** months - 1) / rm);
    const contributions = initial + monthly * months;
    return { year: k, contributions, value, interest: Math.max(0, value - contributions) };
  });
  const last = points[points.length - 1];

  return {
    families: toolRail(),
    open: 'interets-composes',
    fields: [
      ['compound.field.initial', String(initial), '€'],
      ['compound.field.monthly', String(monthly), '€'],
      ['compound.field.horizon', String(years), null],
      ['compound.field.rate', formatNumber(rate, { maxDecimals: 2, locale: 'en' }), '%'],
    ].map(([labelKey, value, unit]) => ({
      label: both((lang) => say('tools', labelKey, lang)),
      value,
      unit: unit ?? both((lang) => say('tools', 'common.unitYears', lang)),
    })),
    heading: both((lang) => say('tools', 'compound.finalCapital', lang)),
    value: both((lang) => formatEur(last.value, { locale: lang })),
    after: both((lang) => say('tools', 'compound.afterYears', lang, { years })),
    // `TOOL_COLORS` in `components/tools/toolkit.tsx`.
    pills: [
      ['var(--brand)', 'common.interest', last.interest],
      ['var(--c-crypto)', 'common.contributions', last.contributions],
    ].map(([color, labelKey, amount]) => ({
      color,
      label: both((lang) => say('tools', labelKey, lang)),
      value: both((lang) => formatEur(amount, { compact: true, locale: lang })),
    })),
    axis: niceAxis(0, last.value),
    x: [
      both((lang) => say('tools', 'common.today', lang)),
      both((lang) => say('tools', 'common.axisFuture', lang, { years })),
    ],
    points: points.map((p) => [cents(p.contributions), cents(p.value)]),
    summary: both((lang) =>
      say('tools', 'compound.summary', lang, {
        initial: formatEur(initial, { locale: lang }),
        monthly: formatEur(monthly, { locale: lang }),
        years,
        rate: formatNumber(rate, { maxDecimals: 2, locale: lang }),
        final: formatEur(last.value, { locale: lang }),
      }),
    ),
    convention: both((lang) => say('tools', 'compound.convention', lang)),
  };
}

/**
 * The first two chapters of the course, as `CourseView.tsx` draws a chapter card.
 *
 * Two and not four: the column they are drawn in is a third of the page beside a
 * photograph of a phone, so a card is a card and four of them would run off the section.
 *
 * The first under way, two sections of its six read, and the second untouched: a course
 * nobody has opened shows nothing of what reading it looks like. `course.json` is 200 kB a
 * language and stays where it is -- what is taken from it is titles, summaries and counts.
 */
function courseChapters() {
  const chapters = LANGS.map((lang) => locales[lang]('course').chapters);
  return chapters[0].slice(0, 2).map((chapter, i) => ({
    emoji: chapter.emoji,
    number: both((lang) => say('course', 'chapterLabel', lang, { n: i + 1 })),
    points: both((lang) =>
      say('course', 'pointsLabel', lang, {
        count: chapter.sections.reduce((n, section) => n + section.items.length, 0),
      }),
    ),
    title: both((lang) => chapters[LANGS.indexOf(lang)][i].title),
    subtitle: both((lang) => chapters[LANGS.indexOf(lang)][i].subtitle),
    pct: i === 0 ? Math.round((2 / chapter.sections.length) * 100) : 0,
  }));
}

/**
 * The rungs of the net-worth ladder, read out of the API's source.
 *
 * As syntax, like the two readers above: `analytics/dto.ts` is a module of decorated
 * validation classes, which Node refuses to strip the types off.
 */
function milestoneSteps() {
  const source = join(ROOT, 'apps/api/src/analytics/dto.ts');
  const tree = ts.createSourceFile(
    source,
    readFileSync(source, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const steps = tree.statements
    .flatMap((statement) => statement.declarationList?.declarations ?? [])
    .find((d) => d.name.getText() === 'MILESTONE_STEPS');
  const elements = (steps?.initializer?.expression ?? steps?.initializer)?.elements ?? [];
  const read = elements.map((entry) =>
    Number(
      entry.properties.find((property) => property.name.getText() === 'threshold').initializer.text,
    ),
  );
  if (read.length === 0) {
    throw new Error(`${source} no longer declares MILESTONE_STEPS as an array literal.`);
  }
  return read;
}

/**
 * The forward curve of `/projections` and the milestones drawn across it.
 *
 * The three lines are `ForwardCurveCard.tsx`'s `projectionCurve()` -- today's net worth
 * compounded at a constant rate, run at that rate and two points either side -- which is
 * six lines of arithmetic in a `.tsx` that imports recharts and cannot be read from here.
 * The rate is the application's own default and the rungs are the API's own Insee ladder,
 * so the only thing written here is the shape of the model.
 */
function projections() {
  const net = last.net;
  const rate = DEFAULT_GROWTH_RATE_PCT;
  const steps = milestoneSteps();
  const target = steps[steps.length - 1];
  const factor = (r) => Math.max(1 + r / 100, 0);
  const horizon = Math.min(40, Math.ceil(Math.log(target / net) / Math.log(factor(rate))) + 2);
  const startYear = anchor.getUTCFullYear();
  const years = Array.from({ length: horizon + 1 }, (_at, y) => ({
    year: startYear + y,
    value: Math.round(net * factor(rate) ** y),
    low: Math.round(net * factor(rate - 2) ** y),
    high: Math.round(net * factor(rate + 2) ** y),
  }));
  const end = years[years.length - 1];

  /** `formatThreshold` in `pages/projections/milestone.ts`. */
  const threshold = (v, lang) =>
    v >= 1_000_000
      ? formatEur(v, { compact: true, locale: lang })
      : formatEur(v, { decimals: Number.isInteger(v) ? 0 : 2, locale: lang });

  return {
    title: both((lang) => say('analytics', 'projections.curveTitle', lang)),
    growth: both((lang) => say('analytics', 'projections.growth', lang)),
    perYear: both((lang) => say('analytics', 'projections.perYear', lang)),
    // `growthAlsoDates` is left out: it guides a reader setting the rate, and the panel
    // prints the rate rather than offering it.
    rate: formatNumber(rate, { maxDecimals: 2, locale: 'en' }),
    // The three curves as the bubble names them, which is the series name alone: the
    // legend below the chart is what carries the rate and the "±2 %" beside them.
    scenarios: ['scenarioMid', 'scenarioHigh', 'scenarioLow'].map((key) =>
      both((lang) => say('analytics', `projections.${key}`, lang)),
    ),
    legend: [
      both(
        (lang) =>
          `${say('analytics', 'projections.scenarioMid', lang)} (${formatPct(rate, { decimals: 0, locale: lang })})`,
      ),
      both((lang) => say('analytics', 'projections.scenarioBand', lang)),
    ],
    note: both((lang) => say('analytics', 'projections.curveNote', lang)),
    axis: niceAxis(0, end.high),
    // Every other decade plus the two ends, which is what fits a pane rather than the
    // sixteen marks recharts spreads over a screen.
    x: [0, Math.round(horizon / 3), Math.round((2 * horizon) / 3), horizon].map((y) => ({
      at: Math.round((y / horizon) * 1000) / 10,
      label: String(startYear + y),
    })),
    // Only the rungs the curve runs between: one under today's figure is already passed,
    // one over the end of the curve would be a line nothing reaches.
    milestones: steps
      .filter((v) => v > net && v <= end.value)
      .map((v) => ({ v, label: both((lang) => threshold(v, lang)) })),
    points: years.map((y) => [y.low, y.value, y.high]),
  };
}

/**
 * The performance card of `/performance`, on the demonstration household's own book.
 *
 * Every figure is `apps/api/src/analytics/perf-math.ts`, called with what the model holds
 * rather than with what a database would hold: the month ends come from the snapshots the
 * seeding service writes verbatim, the dated money-in from the very lots it writes as
 * trades. So the panel prints what the running demonstration prints, and there is one
 * implementation of the Modified Dietz, the chained TWR, the deviation and the IRR for
 * both.
 *
 * The invested bucket is the three securities lines plus the cash sitting on the plan,
 * which is what `investedAt` in the model adds up; the check below is what stops that
 * agreement from going quiet if a holding is ever filed elsewhere.
 */
function performance() {
  const INVESTED = ['etf', 'fund', 'stock'];
  const investedNow = INVESTED.reduce((sum, key) => sum + model.valueNow[key], 0) + PEA_CASH_NOW;
  if (Math.abs(investedNow - last.byCat.investissement) > 0.01) {
    throw new Error(
      `the invested bucket (${last.byCat.investissement}) is no longer the three traded ` +
        `lines and the plan's cash (${investedNow}). The performance panel reads the ` +
        'bucket and the lots of those lines, and the two have to describe the same money.',
    );
  }

  const held = new Set(INVESTED);
  const flows = datedFlows(
    model.lots.map((lot) => ({
      assetId: lot.asset,
      date: model.monthDate(lot.age),
      side: 'buy',
      amount: lot.amount,
    })),
    held,
  );
  const months = monthGrid(
    lastPerMonth(model.snapshots).map((s) => ({
      date: s.date,
      net: s.net,
      invested: s.byCat.investissement ?? 0,
    })),
    flows,
  );
  const investedValue = months.at(-1).invested;
  const measures = derivedMeasures(months, flows, investedValue, DEFAULT_RISK_FREE_PCT);
  const gain = investedValue - flows.total;
  const year = annualTable(months, flows.byYear, true).at(-1);

  const eur = (v) => both((lang) => formatEur(v, { locale: lang }));
  const signedEur = (v) =>
    both((lang) => `${v >= 0 ? '+' : '-'}${formatEur(Math.abs(v), { locale: lang })}`);
  /** `perfPctSigned` and `perfPct` in `lib/portfolioPerformance.ts`: one decimal either way. */
  const pct = (v, sign) =>
    v === null
      ? both(() => '\u2014')
      : both((lang) => formatPct(v, { decimals: 1, sign, locale: lang }));

  return {
    title: both((lang) => say('wealth', 'perf.title', lang)),
    scope: both((lang) => say('wealth', 'perf.subtitle', lang)),
    // The seven tiles of `InvestmentsCard.tsx`, in its own order. `sign` is what the card
    // colours a figure by, and `--positive` is the only one the demonstration ever shows.
    tiles: [
      { label: 'perf.invested.label', value: eur(flows.total) },
      { label: 'perf.investedValue.label', value: eur(investedValue) },
      {
        label: 'perf.unrealizedGain.label',
        value: eur(gain),
        sub: pct((gain / flows.total) * 100, false),
        sign: gain >= 0,
      },
      { label: 'perf.tri.label', value: pct(measures.tri, true), sign: measures.tri >= 0 },
      { label: 'perf.ttwr.label', value: pct(measures.ttwr, true), sign: measures.ttwr >= 0 },
      { label: 'perf.volatility.label', value: pct(measures.volatility, false) },
      {
        label: 'perf.sharpe.label',
        value: both((lang) => formatNumber(measures.sharpe, { decimals: 2, locale: lang })),
      },
    ].map(({ label, ...tile }) => ({ ...tile, label: both((lang) => say('wealth', label, lang)) })),
    // The whole estate in euros under the portfolio in percent, which is `NetWorthBridge`
    // in that same file: the year under way, its variation, and the two it splits into.
    bridge: {
      scope: both((lang) => say('analytics', 'bridge.scope', lang, { year: year.year })),
      figures: [
        ['bridge.variation', null, year.end - year.start],
        ['evolution.contrib.netContributions', 'var(--c-other)', year.apports],
        ['evolution.contrib.gains', 'var(--positive)', year.gainEur],
      ].map(([key, color, value]) => ({
        label: both((lang) => say('analytics', key, lang)),
        color,
        value: signedEur(value),
        sign: value >= 0,
      })),
    },
  };
}

/**
 * The cash-flow diagram of `/budget`, over the month that page opens on.
 *
 * Every rule is the application's: `demo-transactions.ts` writes the very ledger the
 * seeding service puts in a visitor's database, `computePeriod` cuts the window,
 * `isNonExpense` drops the moves that are not spending, and `budgetFlow` sums what is left
 * into the nodes and the links. Nothing about a budget is decided here.
 *
 * The one rule left out is the pairing of a transfer between two of the reader's own
 * accounts, and it is left out because it cannot fire: every operation of the
 * demonstration is on the one checking account and the pairing only matches two different
 * ones. What replaces it is the check below, so the day that stops being true the build
 * stops too.
 */
function budget() {
  const families = new Map(DEFAULT_TAXONOMY.map((node) => [node.key, node.name]));
  const counted = demoTransactions(model, anchor).map((row, i) => {
    const names = families.get(row.parent);
    if (!names) {
      throw new Error(
        `the demonstration files "${row.label.fr}" under ${row.parent}, which is not a family ` +
          'of the shipped tree.',
      );
    }
    return {
      id: `demo-${i}`,
      date: row.date,
      amount: new Decimal(row.amount.toFixed(2)),
      label: row.label,
      categoryId: row.parent,
      // The name is swapped per language below. The exclusion that reads this answers by
      // seed key, so which language sits here does not decide what counts as spending.
      top: { id: row.parent, name: names.fr, seedKey: row.parent },
    };
  });
  const spending = counted.filter((tx) => !isNonExpense(tx.top));
  if (spending.length === counted.length) {
    throw new Error(
      'no operation of the demonstration is filed as a move any more. The budget panel is ' +
        'drawn after that exclusion, so it would silently start counting transfers as spending.',
    );
  }

  const period = computePeriod('1m', anchor);
  const inPeriod = spending.filter((tx) => tx.date >= period.start && tx.date <= period.end);
  // One flow per language, over the same operations under the names the tree hands out in
  // that language: an account seeded in English carries those words, so that is what the
  // English half of the showcase prints.
  const flows = Object.fromEntries(
    LANGS.map((lang) => [
      lang,
      budgetFlow(
        inPeriod.map((tx) => ({
          ...tx,
          label: tx.label[lang],
          top: { ...tx.top, name: families.get(tx.categoryId)[lang] },
        })),
        period,
        anchor,
        lang,
      ),
    ]),
  );
  const { links } = flows.en.sankey;
  // The hue each node is drawn in, by the product's own rule rather than by a list here.
  const nodes = colourNodes(flows.en.sankey.nodes);

  // What a node is worth: what reaches it, or for a source what leaves it. The same
  // quantity recharts hands `SankeyNode` as `payload.value`.
  const worth = nodes.map((_node, i) => {
    const into = links.filter((l) => l.target === i).reduce((sum, l) => sum + l.value, 0);
    return into || links.filter((l) => l.source === i).reduce((sum, l) => sum + l.value, 0);
  });

  // One shape, three sets of words: the five labels the product invents, and the category
  // names and the operation labels each language's own seeding writes.
  //
  // `exact` is what the hover reading says, where the label beside the node says the
  // compact `amount`: `SankeyTooltip.tsx` prints a plain `formatEur`, to the cent.
  return {
    title: both((lang) => say('pages', 'budget.cashflow', lang)),
    nodes: nodes.map((node, i) => ({
      kind: node.kind,
      color: node.color,
      value: cents(worth[i]),
      label: both((lang) => flows[lang].sankey.nodes[i].name),
      amount: both((lang) => formatEur(worth[i], { compact: true, locale: lang })),
      exact: both((lang) => formatEur(worth[i], { locale: lang })),
    })),
    links: links.map((link) => ({
      ...link,
      exact: both((lang) => formatEur(link.value, { locale: lang })),
    })),
  };
}

const panels = {
  anchor: ymd(anchor),
  generator: 'tools/demo-series.mjs',
  bcp47: data.bcp47,
  wealth: wealthPanel(),
  tools: compoundInterest(),
  learn: { chapters: courseChapters() },
  projections: projections(),
  performance: performance(),
  budget: budget(),
};

const panelsJson = await format(JSON.stringify(panels), {
  ...(await resolveConfig(OUT_PANELS)),
  parser: 'json',
});
writeFileSync(OUT_PANELS, panelsJson);
console.log(`${OUT_PANELS}\n${(panelsJson.length / 1024).toFixed(1)} kB`);
