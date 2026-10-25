// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tree } from '../test/sources';

/**
 * The French app addresses its reader as `vous`, everywhere: it once drifted silently,
 * twenty-nine strings in `tu`, both forms on one screen. English is not checked.
 */

const LOCALES_DIR = join(__dirname, 'locales', 'fr');

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

function flatten(value: Json, prefix = ''): [string, Json][] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [[prefix, value]];
  return Object.entries(value).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
}

/**
 * The markers that mean `tu` and cannot mean anything else, each run over the whole
 * French corpus (course included) and matching only real tutoiement; one that fired on
 * ordinary prose would get this file deleted.
 *
 * Deliberately absent: `tien(s)`, `tienne(s)`, also `tenir` ("pour que la comparaison
 * tienne"); and a bare imperative ("Découvre Badlen"), which spelling cannot tell from a
 * noun ("Règle des 72"). A pronominal one is caught by `toi`. `t'` only before a vowel or
 * an h.
 */
const TUTOIEMENT: [name: string, pattern: RegExp][] = [
  ['tu', /(?<![\p{L}’'-])tu(?![\p{L}])/iu],
  ['te', /(?<![\p{L}’'])te(?![\p{L}])/iu],
  ['toi', /(?<![\p{L}’'])toi(?![\p{L}])/iu],
  ['ton', /(?<![\p{L}’'-])ton(?![\p{L}])/iu],
  ['ta', /(?<![\p{L}’'-])ta(?![\p{L}])/iu],
  ['tes', /(?<![\p{L}’'-])tes(?![\p{L}])/iu],
  ["t'", /(?<![\p{L}’'-])t[’'](?=[aeiouyéèêh])/iu],
];

/**
 * Where a marker is a word of the language rather than an address (`ton`, a musical tone,
 * some day): declare the key here with its reason rather than weakening a pattern.
 */
const NOT_AN_ADDRESS = new Set<string>([]);

const namespaces = tree(LOCALES_DIR, (f) => f.endsWith('.json'))
  .map(({ file }) => file.replace(/\.json$/, ''))
  .sort();

describe('the French app says vous', () => {
  it.each(namespaces)('%s addresses the reader as vous, never as tu', (ns) => {
    const file = JSON.parse(readFileSync(join(LOCALES_DIR, `${ns}.json`), 'utf8')) as Json;
    const offenders: string[] = [];

    for (const [key, value] of flatten(file)) {
      if (typeof value !== 'string') continue;
      if (NOT_AN_ADDRESS.has(`${ns}:${key}`)) continue;
      const hit = TUTOIEMENT.filter(([, re]) => re.test(value)).map(([name]) => name);
      if (hit.length) offenders.push(`${ns}:${key} (${hit.join(', ')})  ${value}`);
    }

    expect(offenders).toEqual([]);
  });
});
