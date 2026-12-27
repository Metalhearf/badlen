// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { tree } from './sources';

/**
 * The guard on the em dash, over the two bodies of prose a reader meets: the
 * documentation site and the strings the application prints.
 *
 * An em dash around an aside is the single most recognisable tell of machine-written
 * English. It is not wrong typography, which is what makes it hard to argue with one
 * sentence at a time; what gives it away is how often it turns up, because the same
 * reflex reaches for it in every paragraph and a reader hears the rhythm before they
 * see the glyph. This is the second sweep of these texts, and the first one left
 * forty-seven behind, so the rule is written down here rather than trusted to the next
 * reader's eye.
 *
 * The fix is never one character for another. A hyphen, a semicolon or a colon
 * everywhere is the same tic in a different hat, so each sentence was read and given
 * what it actually wanted: parentheses for a genuine aside, a colon where the second
 * half explains the first, a full stop where two sentences were being held together by
 * punctuation that should not have had to carry them.
 *
 * French is not exempt and was not purged either. In French the em dash in an aside is
 * correct typography, so every French sentence got the same judgement call as its
 * English twin rather than a rule of its own; it happens that none of them read better
 * with the dash kept.
 *
 * The en dash is held to the same rule. Nothing in these two trees used one when this
 * landed, and the cheapest way for the tell to come back is as the glyph beside it.
 */

/** The marks this guard refuses, by the name a failure should print. */
const DASHES = [
  { char: '—', name: 'em dash' },
  { char: '–', name: 'en dash' },
] as const;

const REPO = join(__dirname, '..', '..', '..', '..');
const LOCALES = join(REPO, 'apps', 'web', 'src', 'i18n', 'locales');
const DOCS = join(REPO, 'docs', 'src', 'content', 'docs');

/**
 * The places a dash stays, and why.
 *
 * These are data rather than a cleverer regex on purpose. An exception hidden inside a
 * pattern is an exception nobody can count, and the next contributor cannot tell a rule
 * with a hole in it from a rule that was always meant to have one. A key listed here is
 * a decision somebody made in writing; a key that is not listed is a defect.
 */
const KEPT: { where: string; why: string }[] = [
  {
    where: 'fr/realEstate.json:sheet.none',
    why: 'the glyph a table cell shows for no value, not prose',
  },
  {
    where: 'en/realEstate.json:sheet.none',
    why: 'the glyph a table cell shows for no value, not prose',
  },
  {
    where: 'fr/fees.json:funds.terPlaceholder',
    why: 'the glyph a table cell shows for no value, not prose',
  },
  {
    where: 'en/fees.json:funds.terPlaceholder',
    why: 'the glyph a table cell shows for no value, not prose',
  },
  {
    where: 'fr/fees.json:platform.placeholder',
    why: 'the glyph a table cell shows for no value, not prose',
  },
  {
    where: 'en/fees.json:platform.placeholder',
    why: 'the glyph a table cell shows for no value, not prose',
  },
];

const EXEMPT = new Set(KEPT.map((k) => k.where));

interface Phrase {
  /** What a failure names: the file, and the key or the line inside it. */
  where: string;
  text: string;
}

/** Every string value of a locale file, with its key path. */
function values(file: string, json: unknown, path = ''): Phrase[] {
  if (typeof json === 'string') return [{ where: `${file}:${path}`, text: json }];
  if (Array.isArray(json)) return json.flatMap((v, i) => values(file, v, `${path}.${i}`));
  if (json && typeof json === 'object')
    return Object.entries(json).flatMap(([k, v]) => values(file, v, path ? `${path}.${k}` : k));
  return [];
}

/** Every string the application prints, in both languages. */
function localeStrings(): Phrase[] {
  return tree(LOCALES, (file) => file.endsWith('.json')).flatMap(({ file, text }) =>
    values(file, JSON.parse(text)),
  );
}

/**
 * Every line of every documentation page, by its line number.
 *
 * A page is read line by line rather than as one string because that is what a failure
 * has to name for somebody to go and fix it, and because an image's `alt` is prose a
 * reader meets too: it is read out loud, and the sweep that missed it the first time
 * missed it by treating the page as markup with text in it rather than as text.
 */
function docStrings(): Phrase[] {
  return docPages().flatMap(({ file, text }) =>
    text.split('\n').map((line, i) => ({ where: `docs/${file}:${i + 1}`, text: line })),
  );
}

/** Every page of the site, English and French. */
const docPages = () => tree(DOCS, (file) => file.endsWith('.md') || file.endsWith('.mdx'));

/**
 * Every `--` a page writes where the build will render it as a dash.
 *
 * The glyph sweep above reads sources, and Astro renders Markdown through smartypants,
 * so a hyphen pair is an en dash by the time a reader meets it and five of them shipped
 * on three published pages under a guard that said it covered them. What is masked here
 * is what the renderer itself leaves alone: the frontmatter, a fenced block, an inline
 * code span, an HTML or MDX comment, and the delimiter row of a table.
 */
function pairs({ file, text }: { file: string; text: string }): string[] {
  const found: string[] = [];
  let fence: string | null = null;
  let frontmatter = false;
  let comment = false;
  text.split('\n').forEach((raw, i) => {
    if (i === 0 && raw.trim() === '---') {
      frontmatter = true;
      return;
    }
    if (frontmatter) {
      if (raw.trim() === '---') frontmatter = false;
      return;
    }
    const opened = /^\s*(```+|~~~+)/.exec(raw);
    if (opened) {
      const token = opened[1][0].repeat(3);
      if (fence === null) fence = token;
      else if (fence === token) fence = null;
      return;
    }
    if (fence !== null) return;
    let line = raw.replace(/`[^`]*`/g, '');
    if (comment) {
      const closed = line.indexOf('-->');
      if (closed < 0) return;
      line = line.slice(closed + 3);
      comment = false;
    }
    // A comment is a node boundary to the renderer: deleting it outright would join `-` and `-`.
    line = line.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ');
    const opens = line.indexOf('<!--');
    if (opens >= 0) {
      line = line.slice(0, opens);
      comment = true;
    }
    // A table's delimiter row is syntax, and `|`, `-`, `:` and spaces are all it holds.
    if (/^\s*\|?[\s:|-]+$/.test(line)) return;
    if (line.includes('--')) found.push(`docs/${file}:${i + 1}  ${raw.trim()}`);
  });
  return found;
}

/** Every dash in one phrase that nothing has excused, quoted where it stands. */
function offenders({ where, text }: Phrase): string[] {
  if (EXEMPT.has(where)) return [];
  return DASHES.flatMap(({ char, name }) =>
    [...text.matchAll(new RegExp(char, 'g'))].map(
      (m) => `${where}  ${name}  …${text.slice(Math.max(0, m.index - 36), m.index + 36)}`,
    ),
  );
}

describe('the em dash', () => {
  const everything = (): Phrase[] => [...localeStrings(), ...docStrings()];

  it('really reads both bodies of prose', () => {
    // A scanner that matched nothing would pass the assertion below in silence. These
    // are floors, not counts: they move with every string and every page written.
    expect(localeStrings().length).toBeGreaterThan(4000);
    expect(docStrings().length).toBeGreaterThan(8000);
  });

  it('is in no documentation page and no string the application prints', () => {
    expect(everything().flatMap(offenders)).toEqual([]);
  });

  it('is not written as the `--` the build renders into one', () => {
    expect(docPages().flatMap(pairs)).toEqual([]);
  });

  it('reads that pair where a reader meets it and nowhere else', () => {
    // The masking above is the whole of that scan, so it is what gets a check: a mask
    // that swallowed a page would leave the assertion before this one passing in silence.
    const page = [
      '---',
      'title: A -- page',
      '---',
      '',
      'Prose -- here.',
      '',
      '| A | B |',
      '| --- | --- |',
      '| `x -- y` | <!-- c -- d --> |',
      '',
      'Two hyphens a-<!-- c -->-b and x-{/* c */}-y apart.',
      '',
      'An opener <!<!-- c -->-- rebuilt.',
      '',
      '```sh',
      'cmd -- arg',
      '```',
    ].join('\n');
    expect(pairs({ file: 'probe.md', text: page })).toEqual([
      'docs/probe.md:5  Prose -- here.',
      'docs/probe.md:13  An opener <!<!-- c -->-- rebuilt.',
    ]);
  });

  it('is still in every place that was kept on purpose', () => {
    // An exemption outlives what it excused: a key renamed or a placeholder spelled
    // some other way leaves a line in KEPT that quietly excuses nothing, and the next
    // dash to land under that name is excused by it.
    const dashed = new Set(
      localeStrings()
        .filter((p) => DASHES.some(({ char }) => p.text.includes(char)))
        .map((p) => p.where),
    );
    expect([...EXEMPT].filter((where) => !dashed.has(where))).toEqual([]);
  });
});
