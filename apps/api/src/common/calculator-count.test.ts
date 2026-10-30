// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { API_SRC, tree } from './sources';

/**
 * The number of calculators, which is written out in words in ten places and declared in
 * exactly one.
 *
 * `apps/web/src/components/tools/registry.tsx` is the one declaration, and a calculator
 * added there is picked up by everything that reads it: the rail, the route audit, the
 * Learn bridges. What it is not picked up by is the prose, which counts them in English
 * and in French across the documentation site, the marketing copy, a screenshot's alt
 * text and one comment in the hub itself. No compiler reads a word, so a tool added with
 * the prose left alone leaves nine sentences quietly saying eight.
 *
 * It had already drifted once in the other direction: the eighth calculator, the rule of
 * 72, was in the registry while several of those sentences still said seven.
 *
 * This guard is cheap because the shape is narrow: a numeral immediately before the word,
 * `nine calculators`, `neuf calculatrices`. Nothing else is read, so a sentence that
 * counts them some other way escapes it, and that is an accepted residue rather than a
 * reason to make the pattern cleverer. What it buys is the case that actually happens,
 * two people adding one calculator each at the same time: the first makes every sentence
 * say nine, the second's merge leaves them saying nine over ten tools, and nothing but
 * this file goes red.
 */

const REPO = join(API_SRC, '..', '..', '..');
const REGISTRY = join(REPO, 'apps', 'web', 'src', 'components', 'tools', 'registry.tsx');

/** The trees the prose lives in, and the extensions worth reading in each. */
const PROSE = [
  { root: join(REPO, 'docs', 'src'), keep: /\.(mdx?|ts|astro)$/ },
  { root: join(REPO, 'site', 'src'), keep: /\.(mdx?|ts|astro)$/ },
  { root: join(REPO, 'apps', 'web', 'src'), keep: /\.tsx?$/ },
  { root: join(REPO, 'tools'), keep: /\.mjs$/ },
];

/**
 * The words a count is spelled with, by the number they name. Both languages in one map:
 * `six` is the same word in both, and nothing here needs to know which language a page is
 * written in to read a numeral off it.
 */
const NUMERALS: Record<string, number> = {
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  cinq: 5,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
};

/** `nine calculators`, `neuf calculatrices`, and the three other nouns the prose uses. */
const COUNTED = new RegExp(
  `\\b(${Object.keys(NUMERALS).join('|')})\\s+(calculators?|calculatrices?|calculettes?|calculateurs?)\\b`,
  'gi',
);

/** The slugs declared in the registry, which is where the real number is. */
function declared(): number {
  const text = readFileSync(REGISTRY, 'utf8');
  return [...text.matchAll(/^\s*slug: '[a-z0-9-]+',$/gm)].length;
}

interface Claim {
  /** What a failure names: the file and the line, and the sentence's own words. */
  where: string;
  says: string;
  count: number;
}

function claims(): Claim[] {
  const found: Claim[] = [];
  for (const { root, keep } of PROSE) {
    for (const { file, text } of tree(root, (f) => keep.test(f))) {
      text.split('\n').forEach((line, i) => {
        for (const m of line.matchAll(COUNTED)) {
          const word = m[1]!.toLowerCase();
          found.push({
            where: `${file}:${i + 1}`,
            says: m[0],
            count: NUMERALS[word]!,
          });
        }
      });
    }
  }
  return found;
}

describe('the number of calculators, counted in prose', () => {
  it('is written in several places, so this guard has something to hold', () => {
    expect(claims().length).toBeGreaterThanOrEqual(8);
    expect(declared()).toBeGreaterThan(0);
  });

  it('is the number the registry declares, everywhere it is written out', () => {
    const tools = declared();
    const wrong = claims()
      .filter((c) => c.count !== tools)
      .map((c) => `${c.where}  "${c.says}" but the registry declares ${tools}`);
    expect(wrong).toEqual([]);
  });
});
