// @vitest-environment node
// Nothing here renders, so nothing here needs a browser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tree } from '../test/sources';

/**
 * The French app addresses its reader as `vous`, everywhere.
 *
 * It drifted once already, and silently: twenty-nine strings had slipped into
 * `tu`, concentrated in the projections and in the progress cards, so the same
 * reader was addressed both ways on one screen. The Data tab showed it best, with
 * "Vos données" sitting directly above a "Réinitialiser ma progression" card that
 * said "ta place dans le cours". Nothing failed, because nothing was looking.
 *
 * This is that missing look. English has no such distinction and is not checked.
 */

const LOCALES_DIR = join(__dirname, 'locales', 'fr');

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

function flatten(value: Json, prefix = ''): [string, Json][] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [[prefix, value]];
  return Object.entries(value).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
}

/**
 * The markers that mean `tu` and cannot mean anything else.
 *
 * Each one was run over the whole French corpus, the eight course chapters
 * included, and each one matched nothing but real tutoiement. That is the bar for
 * being in this list: a marker that also fires on ordinary prose would redden the
 * course content and get this file deleted rather than obeyed.
 *
 * Two families are deliberately absent, and it is worth saying why so nobody adds
 * them back:
 *
 *  - `tien`, `tiens`, `tienne`, `tiennes` are also `tenir`. `settings:data.shapeHelp`
 *    ends on "pour que la comparaison tienne", which is a subjunctive and perfectly
 *    good vouvoiement. Nobody writes "le tien" in a user interface, so the marker
 *    costs a false positive and buys nothing.
 *  - a bare imperative, "Découvre Badlen" against "Découvrez Badlen", cannot be told
 *    from a noun by spelling alone: this app's own strings carry "Règle des 72",
 *    "Note (optionnel)" and "Sauvegarde téléchargée", which any imperative pattern
 *    reads as commands. An imperative that pronominalises, "Connecte-toi", is caught
 *    below by `toi`; a bare one is not caught at all, and is left to review.
 *
 * `t'` is matched only before a vowel or an h, where it can only be an elided `te`
 * or `toi`.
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
 * Where a marker above is a word of the language rather than an address to the
 * reader. Empty, and expected to stay nearly so: `ton` the musical tone is the one
 * that could plausibly turn up in a course chapter one day. Declare the key here
 * with the sentence that justifies it rather than weakening a pattern, which is how
 * the other inventories in this repository carry their exceptions.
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
