import { mkdir, writeFile } from 'node:fs/promises';
import type { AstroIntegration } from 'astro';

import { copy } from './components/vitrine/copy';
import { drawShareCard, SHIPPED } from './shareCard';
import type { ScreenLang } from './screens';

/**
 * The picture a network draws beside this site's address when somebody pastes it.
 *
 * ## The box
 *
 * 1200x630 is the one size that clears every box the networks crop to: Open Graph's own
 * guidance asks for 1.91:1 and at least 600x315, X's `summary_large_image` for 2:1 and at
 * least 300x157, and LinkedIn for 1200x627. A larger file is only downscaled on the way to
 * the same box, and a smaller one is refused by the first of the three.
 *
 * ## What is in it
 *
 * A drawing, made by `shareCard.ts` out of the mark, the palette, the product's type and
 * the words of the front page. It was a capture of the overview screen until a reader met
 * it in a feed: a whole interface at the 500 to 600 pixels a card is drawn at holds no
 * amount and no label anybody can read, and an unreadable card is a card nobody clicks.
 *
 * One per language, as the capture was: a French address announces the French interface
 * the way `hreflang` already announces the French page.
 *
 * ## Where it is written
 *
 * After the build, straight into the output, at an address that does not move. The tags
 * are absolute -- a crawler has no document to resolve a relative address against -- so
 * they point at the published site whether they were written by a build or by the
 * development server, which is why nothing has to serve this file locally.
 *
 * PNG, because every network reads it. WebP is read by most of them and by not all the
 * messaging clients that draw these cards, and a card nobody can decode is no card.
 */

/** Where the card is published, per language. Both halves of the site point here. */
const ADDRESS: Record<ScreenLang, string> = {
  en: '/og/en.png',
  fr: '/og/fr.png',
};

export function shareCard(lang: ScreenLang) {
  return {
    src: ADDRESS[lang],
    // Everything the drawing carries in words, which is what a card is read for.
    alt: `Badlen.fr. ${copy[lang].hero.category}. ${copy[lang].hero.title}`,
    width: 1200,
    height: 630,
  };
}

/** Draws both cards into the built site, and says what each one weighs. */
export function shareCards(): AstroIntegration {
  return {
    name: 'badlen:share-cards',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        await mkdir(new URL('./og/', dir), { recursive: true });
        for (const lang of Object.keys(ADDRESS) as ScreenLang[]) {
          const png = await drawShareCard(lang, SHIPPED);
          await writeFile(new URL(`.${ADDRESS[lang]}`, dir), png);
          logger.info(`${ADDRESS[lang]} (${SHIPPED}) ${(png.length / 1024).toFixed(1)} kB`);
        }
      },
    },
  };
}
