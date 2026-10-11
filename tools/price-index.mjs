#!/usr/bin/env node
/**
 * Writes the consumer price index the salary-against-inflation simulator deflates with.
 *
 * The series is Insee's `011814630` -- *indice des prix à la consommation*, base 2025,
 * ensemble des ménages, France entière, all items -- and it ships in the repository rather
 * than being fetched when a reader opens the tool. Four reasons, in order:
 *
 *   1. the app would otherwise contact a sixth outside service (`README.md` names five),
 *      for a figure that moves once a month;
 *   2. a self-hosted instance with no outbound access keeps the whole tool;
 *   3. the screen can say where the series stops, because the last month is in the file
 *      and not in an HTTP answer that may not arrive;
 *   4. the screenshots, the tests and the showcase give the same figure in six months.
 *
 * `pnpm price-index` rewrites `apps/web/src/components/tools/priceIndex.ts`;
 * `pnpm price-index:check` regenerates it in memory and fails on any difference. Same
 * shape as `tools/api-reference.mjs`, and for the same reason: a generated file that is
 * allowed to drift from its source is a file that lies.
 *
 * ## What it refuses to write, and why each check exists
 *
 * In 2026 both statistics publishers changed the identity of their price series without
 * the old URL ceasing to answer. Insee's `001759970` (base 2015) is now titled "Séries
 * arrêtées" and still returns 200 with data stopping in December 2025. A check that only
 * asked "did the request succeed" would have seen nothing and served 2025 prices for
 * months.
 *
 * Its continuation is `011814630`: a pure rebasing, the two apart by a constant 1.2095
 * and their year-on-year rates by at most 0.02 point over 360 common months. Three
 * idbanks later sits `011814633`, same title plus "y compris loyers imputés", a different
 * index -- 5.30 % against 6.08 % at the July 2022 peak, and 1.3 points of cumulative
 * inflation apart over six years. That one shipped here by mistake until October 2026,
 * which is why check 2 holds the whole title and not just its base.
 *
 * So nothing is written until all of this holds:
 *
 *   1. `IDBANK` is exactly the series asked for;
 *   2. `TITLE_FR` is still word for word the title asked for -- a rebasing renames it, and
 *      so does the neighbour that measures something else;
 *   3. the title does not say "Séries arrêtées";
 *   4. the months are contiguous from the first to the last, with no hole;
 *   5. the number of points has not gone down against the file in place;
 *   6. no year-on-year change exceeds ±15 points, which is the guard against a field read
 *      out of its column;
 *   7. the values the two have in common are identical. Insee revises the IPC rarely; a
 *      revision is legitimate but has to be seen, so it stops the run and asks for
 *      `--allow-revisions`.
 *
 * ## No XML dependency
 *
 * Node has no XML parser and this document does not need one: SDMX-ML serves one flat
 * `<Series>` element whose attributes carry the metadata, then one self-closing `<Obs/>`
 * per month. A regular expression over those two shapes, plus the seven assertions above,
 * is the whole reader. Adding a parser to the repository for it would be a dependency
 * bought to read fifteen lines.
 *
 * ## Licence
 *
 * Insee publishes under the Licence Ouverte / Open Licence 2.0 (Etalab): free reuse,
 * including commercial, on condition the source and the date of its last update are
 * named. Both are written into the generated file, which is also what the tool shows the
 * reader.
 */
import prettier from 'prettier';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(REPO, 'apps', 'web', 'src', 'components', 'tools', 'priceIndex.ts');

/**
 * The series, behind a constant. Switching publisher (Eurostat serves the harmonised index
 * for twenty-seven countries from one query) costs this block and the provenance line the
 * screen prints, not the tool: the generated file has the same shape either way.
 */
const SERIES = {
  id: '011814630',
  url: 'https://bdm.insee.fr/series/sdmx/data/SERIES_BDM/011814630',
  /** The words that say the file still describes the index it was written for. */
  titleMustContain:
    'Indice des prix à la consommation - Base 2025 - Ensemble des ménages - France - ' +
    'Nomenclature Coicop : 00 - Ensemble',
  base: 2025,
  source: 'Insee',
};

/** The guard against a decimal read out of the wrong column, in points of annual change. */
const MAX_YEAR_ON_YEAR = 15;

const allowRevisions = process.argv.includes('--allow-revisions');
const checking = process.argv.includes('--check');

function stop(...lines) {
  for (const line of lines) console.error(`price-index: ${line}`);
  process.exit(1);
}

/** The `<Series>` attributes and the `<Obs/>` rows, read off the flat SDMX-ML document. */
function parse(xml) {
  const series = /<Series\b([^>]*)>/.exec(xml);
  if (!series) stop(`${SERIES.url} answered with no <Series> element.`);
  const attribute = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(series[1])?.[1];
  const points = [];
  for (const obs of xml.matchAll(/<Obs\b([^>]*)\/>/g)) {
    const month = /\bTIME_PERIOD="([^"]*)"/.exec(obs[1])?.[1];
    const value = /\bOBS_VALUE="([^"]*)"/.exec(obs[1])?.[1];
    if (month && value !== undefined) points.push({ month, value: Number(value) });
  }
  return {
    idbank: attribute('IDBANK'),
    title: attribute('TITLE_FR'),
    publishedAt: attribute('LAST_UPDATE'),
    // Insee serves the most recent month first.
    points: points.sort((a, b) => a.month.localeCompare(b.month)),
  };
}

/** Months between two `YYYY-MM`, so contiguity is arithmetic rather than string work. */
function monthNumber(month) {
  const [year, m] = month.split('-').map(Number);
  return year * 12 + (m - 1);
}

function validate(read) {
  if (read.idbank !== SERIES.id)
    stop(
      `the answer carries IDBANK ${read.idbank}, not ${SERIES.id}.`,
      'The series behind that address changed identity. Do not widen this check: read the',
      'new series, decide whether it is the same index, and edit SERIES above.',
    );
  if (!read.title?.includes(SERIES.titleMustContain))
    stop(
      `the title is no longer "${SERIES.titleMustContain}":`,
      `  ${read.title}`,
      'A rebasing and a neighbouring series both read like this one and measure something',
      'else, so the whole embedded series would have to be replaced rather than extended.',
    );
  if (/arrêtée/i.test(read.title))
    stop(
      `Insee marks this series as stopped: ${read.title}`,
      'Find the series that replaced it before regenerating.',
    );
  if (!/^\d{4}-\d{2}-\d{2}$/.test(read.publishedAt ?? ''))
    stop(`LAST_UPDATE is not a date: ${read.publishedAt}`);
  if (read.points.length < 2) stop(`only ${read.points.length} observation(s) came back.`);

  for (let i = 1; i < read.points.length; i += 1) {
    const expected = monthNumber(read.points[i - 1].month) + 1;
    if (monthNumber(read.points[i].month) !== expected)
      stop(
        `the series has a hole: ${read.points[i - 1].month} is followed by ${read.points[i].month}.`,
        'The tool indexes month by month and cannot interpolate a missing one.',
      );
  }
  for (const p of read.points) {
    if (!Number.isFinite(p.value) || p.value <= 0) stop(`${p.month} carries ${p.value}.`);
  }
  for (let i = 12; i < read.points.length; i += 1) {
    const yoy = (read.points[i].value / read.points[i - 12].value - 1) * 100;
    if (Math.abs(yoy) > MAX_YEAR_ON_YEAR)
      stop(
        `${read.points[i].month} is ${yoy.toFixed(1)} % above the same month a year earlier.`,
        `Nothing past ±${MAX_YEAR_ON_YEAR} points is read as an index; this looks like a`,
        'shifted column rather than a price movement.',
      );
  }
}

/** The file in place, read back as numbers so the new series can be held against it. */
function inPlace() {
  let current;
  try {
    current = readFileSync(OUT, 'utf8');
  } catch {
    return null;
  }
  const first = /firstMonth: '([\d-]+)'/.exec(current)?.[1];
  const values = /values: \[([\s\S]*?)\]/.exec(current)?.[1];
  if (!first || !values) return null;
  // The trailing comma prettier leaves before `]` would otherwise count as a value of 0.
  const written = values.split(',').filter((v) => v.trim() !== '');
  return { first, values: written.map(Number).filter(Number.isFinite) };
}

function compare(read, previous) {
  if (!previous) return;
  if (previous.first !== read.points[0].month)
    stop(
      `the file in place starts at ${previous.first} and the answer starts at ${read.points[0].month}.`,
      'A series that lost its oldest months is a series that changed, not one that grew.',
    );
  if (read.points.length < previous.values.length)
    stop(
      `the answer has ${read.points.length} months, the file in place ${previous.values.length}.`,
      'An index does not shrink; this is a truncated answer, not a shorter series.',
    );
  if (allowRevisions) return;
  for (let i = 0; i < previous.values.length; i += 1) {
    if (previous.values[i] === read.points[i].value) continue;
    stop(
      `${read.points[i].month} was ${previous.values[i]} and is now ${read.points[i].value}.`,
      'Insee revises the IPC rarely, so a changed past month is worth looking at rather',
      'than absorbing. Run `pnpm price-index --allow-revisions` once you have.',
    );
  }
}

/**
 * The generated module. A TypeScript file rather than a JSON one: it carries its metadata
 * as typed constants with the docblock that explains them, it goes through prettier,
 * eslint and the typecheck like the rest of the repository, and knip sees it.
 */
function render(read) {
  const first = read.points[0].month;
  const last = read.points[read.points.length - 1].month;
  return `/**
 * The French consumer price index, embedded.
 *
 * Generated by \`pnpm price-index\` from Insee's dissemination API. Do not edit by hand:
 * \`pnpm price-index:check\` regenerates it and fails on any difference.
 *
 * Source: ${SERIES.source}, series ${SERIES.id}, last updated ${read.publishedAt}.
 * Licence Ouverte / Open Licence 2.0 (Etalab), which asks for the source and that date to
 * be named -- they are, here and on the screen the simulator draws.
 *
 * It starts in ${first} because that is where Insee's base 2025 series starts. The base
 * 2015 series it rebases reaches back to 1990, and stitching the two would ship a figure
 * computed here rather than one Insee published, so the simulator refuses months before
 * ${first} instead.
 *
 * It lives beside the simulator, in the chunk loaded on demand, and not in
 * \`packages/shared\`: that package is imported by code on the first paint of every page,
 * the sign-in screen included, and three kilobytes of prices have no business travelling
 * there. \`lib/courseOutline.ts\` is in the repository for the same reason.
 */
export const PRICE_INDEX = {
  source: '${SERIES.source}',
  seriesId: '${SERIES.id}',
  title: ${JSON.stringify(read.title)},
  base: ${SERIES.base},
  /** The day the publisher says it last updated the series. */
  publishedAt: '${read.publishedAt}',
  /** First and last month served, in \`YYYY-MM\`. */
  firstMonth: '${first}',
  lastMonth: '${last}',
  /** One value per month from \`firstMonth\` on, with no hole. */
  values: [${read.points.map((p) => p.value).join(', ')}],
} as const;
`;
}

const answer = await fetch(SERIES.url).catch((e) => stop(`${SERIES.url} is unreachable: ${e}`));
if (!answer.ok) stop(`${SERIES.url} answered ${answer.status}.`);
const read = parse(await answer.text());
validate(read);
const previous = inPlace();
compare(read, previous);

const formatted = await prettier.format(render(read), {
  ...(await prettier.resolveConfig(OUT)),
  filepath: OUT,
});
const shown = relative(REPO, OUT);

if (checking) {
  const current = (() => {
    try {
      return readFileSync(OUT, 'utf8');
    } catch {
      return '';
    }
  })();
  if (current !== formatted) {
    console.error(`price-index: ${shown} no longer matches Insee. Run \`pnpm price-index\`.`);
    const a = current.split('\n');
    const b = formatted.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      if (a[i] === b[i]) continue;
      console.error(`  first difference at line ${i + 1}:`);
      console.error(`  on disk: ${(a[i] ?? '(end of file)').slice(0, 120)}`);
      console.error(`  at Insee: ${(b[i] ?? '(end of file)').slice(0, 120)}`);
      break;
    }
    process.exit(1);
  }
  console.log(
    `price-index: ${shown} matches Insee (${read.points.length} months, ` +
      `${read.points[0].month} to ${read.points[read.points.length - 1].month})`,
  );
  process.exit(0);
}

writeFileSync(OUT, formatted);
console.log(
  `price-index: wrote ${shown} (${read.points.length} months, ` +
    `${read.points[0].month} to ${read.points[read.points.length - 1].month}, ` +
    `updated ${read.publishedAt})`,
);
