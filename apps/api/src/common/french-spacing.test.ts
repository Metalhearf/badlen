// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSource, tree } from './sources';

/**
 * The guard on the space French typography puts before a double punctuation mark: one
 * regime over both bodies of French the reader meets, the strings the application prints
 * and the French half of the documentation site.
 *
 * French puts a space before `:`, `;`, `?` and `!` and inside `« … »`, and English puts
 * none, so these are the marks whose spelling depends on the language around them. The
 * space has to be a no-break one, because an ordinary space lets the mark open the next
 * line, which is the whole defect being removed.
 *
 * Two characters, and the difference is deliberate. The application writes the narrow
 * no-break space U+202F, chosen when about five hundred of its strings were spelled three
 * ways at once. The documentation site writes U+00A0, which is what `docs/TRANSLATION.md`
 * tells a translator to type and what a translator can actually type. So a page is held to
 * "a no-break space" rather than to one of them: a page quoting a product message
 * verbatim keeps the space the product really writes, which `docs/TRANSLATION.md` asks for
 * in those words, and eleven quotations rely on it.
 *
 * What it reads is written out below rather than described, because the sentence this
 * docblock used to carry -- every French string the reader can meet -- was true of the
 * application and false of the documentation pages beside it, 25 of which carried 180
 * marks spaced the English way under a guard that said it covered them.
 *
 * What it still does not read, measured rather than guessed: the application's `;`, `?`
 * and `« … »`, which are 198 strings away from this regime and are not part of the sweep
 * that landed it. The colon is the only mark held on that side.
 *
 * The showcase is the third body and it joined late, for the same reason the pages did: a
 * design pass found the one ordinary space in `copy.ts` that nothing here was reading.
 */

/** The space the application writes before a double mark. */
const NNBSP = '\u202f';

/** The space the documentation site writes, the one `docs/TRANSLATION.md` prescribes. */
const NBSP = '\u00a0';

const SPACES = ` ${NBSP}${NNBSP}`;

/**
 * A mark that closes a clause, with whatever space it already carries.
 *
 * Something other than a space or the mark itself before it, and a space or the end of
 * the string after it: that is the mark that closes a clause. `https://`, `12:30`, `1:2`
 * and `:::note` are all spelled some other way, so none of them is one of these.
 */
const closing = (mark: string) =>
  new RegExp(`(?<=[^\\s${mark}])([${SPACES}]?)${mark}(?=\\s|$)`, 'g');

const COLON = [closing(':')];
const FRENCH_MARKS = [
  ...COLON,
  closing(';'),
  closing('\\?'),
  closing('!'),
  new RegExp(`«([${SPACES}]?)(?=\\S)`, 'g'),
  new RegExp(`(?<=\\S)([${SPACES}]?)»`, 'g'),
];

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

/** Every mark in one string that carries the wrong space, or none. */
function offenders({ where, text }: Phrase, rules: RegExp[], allowed: readonly string[]): string[] {
  const scanned = text.replace(INTERPOLATION, ' ');
  return rules.flatMap((rule) =>
    [...scanned.matchAll(rule)]
      .filter((m) => !allowed.includes(m[1]!))
      .map((m) => `${where}  …${scanned.slice(Math.max(0, m.index - 24), m.index + 2)}`),
  );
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
const CONTENT = join(REPO, 'docs', 'src', 'content', 'docs');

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

/**
 * The French half of the front page's prose, which is the site's and not the application's:
 * four pages written in `site/src/components/`, held to the documentation's own space.
 */
function showcaseStrings(): Phrase[] {
  const SITE = join(REPO, 'site', 'src', 'components');
  const halves: [string, string, string][] = [
    ['copy.ts', 'const fr: Copy = {', 'export const copy'],
    ['privacy.ts', 'const fr: PrivacyCopy = {', 'export const privacy'],
  ];
  return halves.flatMap(([file, open, close]) => {
    const [french, line] = between(readFileSync(join(SITE, file), 'utf8'), open, close);
    return literals(`site/${file}`, french, line);
  });
}

/** The French half of the advice page's sentences. */
function adviceStrings(): Phrase[] {
  const file = 'recommendations/messages.ts';
  const [fr, line] = between(readSource(file), 'const FR: Copy = {', 'const EN: Copy = {');
  return literals(file, fr, line);
}

/** Replaces a run with spaces, so every offset in the page still points where it did. */
const blankOut = (run: string): string => run.replace(/[^\n]/g, ' ');

/**
 * A page with everything that is not prose blanked out, line numbers and columns intact.
 *
 * A colon inside a fence, a path, an address or a YAML key is not punctuation and takes
 * no space, so those runs are removed before the marks are counted rather than excused
 * one by one afterwards. Frontmatter is the one place both live on the same line: the
 * key is blanked and its value is kept, because a `description:` is the sentence a search
 * engine prints.
 */
const prose = (page: string): string =>
  page
    .replace(/^---\n[\s\S]*?\n---/, (front) =>
      front.replace(/^[ \t]*#.*$/gm, blankOut).replace(/^[ \t]*[\w-]+:/gm, blankOut),
    )
    .replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[ \t]*$/gm, blankOut)
    .replace(/`[^`]*`/g, blankOut)
    .replace(/^import .*$/gm, blankOut)
    // The link's target before any bare address, and that order is the whole of it: `\S+`
    // ends at the space, so it ate the `)` closing a markdown link, and `](` was then left
    // looking for a parenthesis dozens of lines further down. Seven such runs blanked 169
    // lines of `limits.md` alone, and the 34 ordinary spaces behind them read as prose
    // nobody had written.
    .replace(/\]\([^)]*\)/g, blankOut)
    .replace(/https?:\/\/\S+/g, blankOut);

/**
 * The generated reference is the one French page held to no rule here.
 *
 * `tools/api-reference.mjs` writes it from the controller, and everything under its
 * opening note is English on purpose -- paths, scopes and field names are English, and a
 * translated reference would match nothing the server accepts. The French sentences it
 * does carry are written in the generator, with the space already in them, so the rule
 * they answer to is the one holding that file rather than this one.
 */
const GENERATED = 'fr/automation/api-reference.md';

/** The pages of one language: French under `fr/`, English everywhere else. */
const pages = (lang: 'en' | 'fr'): { where: string; text: string }[] =>
  tree(CONTENT, (file) => file.endsWith('.md') || file.endsWith('.mdx'))
    .filter(({ file }) => file.startsWith('fr/') === (lang === 'fr'))
    .map(({ file, text }) => ({ where: file, text }));

/** Every line of every French page, by its line number, code and addresses removed. */
function docStrings(): Phrase[] {
  return pages('fr')
    .filter(({ where }) => where !== GENERATED)
    .flatMap(({ where, text }) =>
      prose(text)
        .split('\n')
        .map((line, i) => ({ where: `docs/${where}:${i + 1}`, text: line })),
    );
}

describe('the space before a French double mark', () => {
  const appStrings = (): Phrase[] => [...localeStrings(), ...errorStrings(), ...adviceStrings()];

  it('really reads both bodies of French', () => {
    // A scanner that matched nothing would pass the assertions below in silence. These
    // are floors, not counts: they move with every sentence and every page written.
    expect(localeStrings().length).toBeGreaterThan(2000);
    expect(errorStrings().length).toBeGreaterThan(200);
    expect(adviceStrings().length).toBeGreaterThan(40);
    expect(appStrings().filter((p) => p.text.includes(':')).length).toBeGreaterThan(400);
    expect(docStrings().length).toBeGreaterThan(4000);
    expect(docStrings().filter((p) => p.text.includes(':')).length).toBeGreaterThan(300);
    expect(showcaseStrings().length).toBeGreaterThan(200);
  });

  it('reads a page as prose and not as code', () => {
    const page = [
      '---',
      '# Un commentaire : pas une phrase publiée.',
      'title: Sauvegarder',
      'description: Deux copies : celle du lecteur et celle de la machine.',
      '---',
      '',
      'Le dump se prend à froid : rien ne doit écrire pendant.',
      '',
      '```yaml',
      'services:',
      '  db: postgres:18-alpine',
      '```',
      '',
      'Lisez `POSTGRES_USER: badlen` dans [le guide](/fr/docs/install/) ou sur https://exemple.fr/a:b.',
    ].join('\n');
    const found = prose(page)
      .split('\n')
      .flatMap((line, i) => offenders({ where: `${i + 1}`, text: line }, FRENCH_MARKS, [NBSP]));
    // The quoted run keeps the blanks the mask left, so each is trimmed to its words.
    expect(found.map((line) => line.replace(/\s+…\s*/, ' '))).toEqual([
      '4 Deux copies :',
      '7 Le dump se prend à froid :',
    ]);
  });

  it('is the narrow no-break space, in every French string the application prints', () => {
    expect(appStrings().flatMap((p) => offenders(p, COLON, [NNBSP]))).toEqual([]);
  });

  it('is a no-break space, on every French page of the documentation site', () => {
    expect(
      [...docStrings(), ...showcaseStrings()].flatMap((p) =>
        offenders(p, FRENCH_MARKS, [NBSP, NNBSP]),
      ),
    ).toEqual([]);
  });

  it('is on no English page, where the rule does not exist', () => {
    // The sweep that put it on the French pages had to stop at the language boundary, and
    // the cheapest way for it to cross is a later sweep run one directory too high.
    expect(
      pages('en')
        .filter(({ text }) => text.includes(NBSP) || text.includes(NNBSP))
        .map(({ where }) => where),
    ).toEqual([]);
  });
});
