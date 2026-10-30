#!/usr/bin/env node
/**
 * Every share card the product can draw, written into one directory to be looked at,
 * without building the site: the four `DESIGNS`, both languages, at 1200 (what a network
 * is served) and 400 (what a feed draws, the real test). It calls `site/src/shareCard.ts`
 * and holds no copy of it.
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
// A literal specifier: knip reads the string, and a computed one hides the import.
const { DESIGNS, SHIPPED, drawShareCard } = await import('../site/src/shareCard.ts');
// sharp is the site's dependency, resolved through its package.json.
const require = createRequire(join(HERE, '../site/package.json'));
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
