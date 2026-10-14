#!/usr/bin/env node
/**
 * Every share card the product can draw, written into one directory to be looked at.
 *
 * The card is drawn by `docs/src/shareCard.ts` out of the mark, the palette, the type and
 * the words of the front page, and until now the only way to see one was to build the
 * whole site: `shareCards()` runs on `astro:build:done` and writes the two the site
 * ships. That is the wrong loop for the question this answers, which is "I have changed
 * the mark, what does it look like now" -- a mark reaches all four drawings, in both
 * languages, and the one that matters is the one a feed draws smallest.
 *
 * So the whole series comes out at once: the four drawings `DESIGNS` names, both halves
 * of the site, and both sizes. 1200 is what a network is served and what the card is
 * composed at; 400 is what a feed actually draws it at, and `shareCard.ts` says in its
 * own words that the second size is the test. A drawing that reads at 1200 and not at 400
 * is a drawing that failed, and the only way to know is to have both in front of you.
 *
 * It calls the product's own drawing and holds no copy of it: a palette change, a
 * reworded sentence or a new mark reaches these images with nothing to do here.
 *
 *   pnpm share-cards              # the whole series into tools/share-cards-out/
 *   OUT_DIR=/tmp/cards pnpm share-cards
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTypeScriptSources } from './lib/typescript-sources.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = process.env.OUT_DIR ?? join(HERE, 'share-cards-out');
/** What a network is served, and what a feed draws it at. */
const WIDTHS = [1200, 400];
const LANGS = ['en', 'fr'];

readTypeScriptSources();
// A literal specifier rather than one built from `HERE`: knip reads the string, and a
// computed one leaves `DESIGNS` looking like an export nothing imports.
const { DESIGNS, SHIPPED, drawShareCard } = await import('../docs/src/shareCard.ts');
// sharp is the site's dependency, reached the way a script outside a workspace has to
// reach one: through that workspace's own package.json.
const require = createRequire(join(HERE, '../docs/package.json'));
const sharp = (await import(require.resolve('sharp'))).default;

await mkdir(OUT_DIR, { recursive: true });

const written = [];
for (const design of DESIGNS) {
  for (const lang of LANGS) {
    const full = await drawShareCard(lang, design);
    for (const width of WIDTHS) {
      const png =
        width === 1200
          ? full
          : await sharp(full).resize({ width }).png({ palette: true }).toBuffer();
      const { width: drawn } = await sharp(png).metadata();
      if (drawn !== width) throw new Error(`asked for ${width} wide and got ${drawn}`);
      const name = `${design}-${lang}-${width}.png`;
      await writeFile(join(OUT_DIR, name), png);
      written.push({ name, size: png.length });
    }
  }
}

console.log(`${written.length} cards written to ${OUT_DIR}`);
for (const card of written) {
  const shipped = card.name.startsWith(`${SHIPPED}-`) ? '  <- the one the site ships' : '';
  console.log(`  ${card.name.padEnd(24)} ${(card.size / 1024).toFixed(1)} kB${shipped}`);
}
