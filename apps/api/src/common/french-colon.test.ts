// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { readSource, tree } from './sources';

/**
 * The guard on the space before a French colon: one regime, everywhere the product
 * speaks French.
 *
 * French typography puts a space before `:` and English puts none, so a colon is one of
 * the few marks whose spelling depends on the language around it. The product was writing
 * it three ways at once -- a plain space, no space at all, and four non-breaking ones in
 * `settings.json` -- which made "Restauré:" and "Effacé :" neighbours in the same file.
 * The space chosen here is the narrow no-break space, U+202F: no-break because a colon
 * must not open a line, narrow because that is the width French typography asks for.
 *
 * This runs over every French string the reader can meet: the fifteen locale files, the
 * French half of `errors.ts`, and the French half of `recommendations/messages.ts`. The
 * English halves are left alone on purpose -- the rule is about French -- and nothing
 * below reads them.
 *
 * It exists because the fix was mechanical over about five hundred strings and the next
 * one is a single sentence typed by hand. A rule held by five hundred examples and no
 * test is a rule that lasts until the next contributor types an ordinary space.
 */

/** The space French typography asks for before a colon. */
const NNBSP = '\u202f';

/**
 * A colon that closes a clause, with whatever space it already carries.
 *
 * Something other than a space before it and a space or the end of the string after it:
 * that is the colon that announces what follows. `https://`, `12:30` and `1:2` are all
 * followed by something that is not a space, so none of them is one of these.
 */
const CLAUSE_COLON = /(?<=[^\s:])([ \u00a0\u202f]?):(?=\s|$)/g;

/** A string literal of either quote, template literals included. */
const LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/gs;

/** `${…}` inside a template literal: code, not prose. */
const INTERPOLATION = /\$\{[^}]*\}/g;

/**
 * A literal's source spelling, read as the string it produces.
 *
 * The narrow space is written as the escape `\u202f` in TypeScript rather than typed, because
 * `no-irregular-whitespace` refuses the character itself inside a template literal and an
 * invisible one in source is nobody's friend. A scan of the source therefore has to
 * decode it, or it reads the four characters of the escape as an ordinary word and reports
 * every sentence that already obeys the rule.
 */
const decoded = (body: string): string =>
  body
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\n/g, '\n');

interface Phrase {
  /** What a failure names: the file, and the key or the line inside it. */
  where: string;
  text: string;
}

/** Every colon in one string that carries the wrong space, or none. */
function offenders({ where, text }: Phrase): string[] {
  const prose = text.replace(INTERPOLATION, ' ');
  return [...prose.matchAll(CLAUSE_COLON)]
    .filter((m) => m[1] !== NNBSP)
    .map((m) => `${where}  …${prose.slice(Math.max(0, m.index - 24), m.index + 2)}`);
}

/** Every string value of a locale file, with its key path. */
function values(file: string, json: unknown, path = ''): Phrase[] {
  if (typeof json === 'string') return [{ where: `${file}:${path}`, text: json }];
  if (Array.isArray(json)) return json.flatMap((v, i) => values(file, v, `${path}.${i}`));
  if (json && typeof json === 'object')
    return Object.entries(json).flatMap(([k, v]) => values(file, v, path ? `${path}.${k}` : k));
  return [];
}

/**
 * The string literals of a slice of TypeScript, by their line.
 *
 * A key is written outside its quotes (`'account.notFound': '…'`), so reading literals
 * rather than lines is what keeps the scan off the colon that separates them. Comments
 * are not literals either, and the docblocks in `errors.ts` are English prose full of
 * colons.
 */
function literals(file: string, source: string, firstLine: number): Phrase[] {
  const found: Phrase[] = [];
  for (const m of source.matchAll(LITERAL)) {
    const line = firstLine + source.slice(0, m.index).split('\n').length - 1;
    found.push({ where: `${file}:${line}`, text: decoded(m[0].slice(1, -1)) });
  }
  return found;
}

/** The slice of a file between two markers, with the line its first character is on. */
function between(source: string, open: string, close: string): [string, number] {
  const start = source.indexOf(open);
  const end = source.indexOf(close, start);
  expect([start, end].includes(-1)).toBe(false);
  return [source.slice(start, end), source.slice(0, start).split('\n').length];
}

const REPO = join(__dirname, '..', '..', '..', '..');
const FR_LOCALES = join(REPO, 'apps', 'web', 'src', 'i18n', 'locales', 'fr');

function localeStrings(): Phrase[] {
  return tree(FR_LOCALES, (file) => file.endsWith('.json')).flatMap(({ file, text }) =>
    values(`fr/${file}`, JSON.parse(text)),
  );
}

/**
 * The French half of `errors.ts`: the static table, then the `fr` arm of each
 * parameterised message. The `en` arms sit beside them in the same object, so the arms
 * are told apart by the key that opens them rather than by position in the file.
 */
function errorStrings(): Phrase[] {
  const source = readSource('common/errors.ts');
  const [table, tableLine] = between(source, 'const FR = {', 'const EN:');
  const [parameterized, paramLine] = between(source, 'const PARAMETERIZED = {', 'const TABLE:');
  const french = parameterized.split('\n').map((line, i) => ({ line, at: paramLine + i }));
  const kept: Phrase[] = [];
  let arm = '';
  for (const { line, at } of french) {
    const opens = /^\s*(fr|en):/.exec(line);
    if (opens) arm = opens[1]!;
    if (arm === 'fr') kept.push(...literals('common/errors.ts', line, at));
  }
  return [...literals('common/errors.ts', table, tableLine), ...kept];
}

/** The French half of the advice page's sentences. */
function adviceStrings(): Phrase[] {
  const file = 'recommendations/messages.ts';
  const [fr, line] = between(readSource(file), 'const FR: Copy = {', 'const EN: Copy = {');
  return literals(file, fr, line);
}

describe('the space before a French colon', () => {
  const everything = (): Phrase[] => [...localeStrings(), ...errorStrings(), ...adviceStrings()];

  it('really reads the French the product speaks', () => {
    // A scanner that matched nothing would pass the assertion below in silence. These
    // are floors, not counts: they move with every sentence written.
    expect(localeStrings().length).toBeGreaterThan(2000);
    expect(errorStrings().length).toBeGreaterThan(200);
    expect(adviceStrings().length).toBeGreaterThan(40);
    expect(everything().filter((p) => p.text.includes(':')).length).toBeGreaterThan(400);
  });

  it('is the narrow no-break space, in every French string', () => {
    expect(everything().flatMap(offenders)).toEqual([]);
  });
});
