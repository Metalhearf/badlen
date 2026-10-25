import { mkdir, writeFile } from 'node:fs/promises';
import type { AstroIntegration } from 'astro';

import { copy } from './components/vitrine/copy';
import { drawShareCard, SHIPPED } from './shareCard';
import type { ScreenLang } from './screens';

/**
 * The picture a network draws beside this site's address when somebody pastes it.
 *
 * 1200x630 clears every crop: Open Graph asks 1.91:1 and at least 600x315, X's
 * `summary_large_image` 2:1 and at least 300x157, LinkedIn 1200x627.
 *
 * A drawing by `shareCard.ts` (mark, palette, type, the front page's words), not a capture:
 * a whole interface at a card's 500 to 600 pixels is unreadable. One per language, like
 * `hreflang`. Written into the output after the build, at fixed absolute addresses, so
 * nothing serves it locally. PNG: not every messaging client decodes WebP.
 */

/** Where the card is published, per language. Both halves of the site point here. */
const ADDRESS: Record<ScreenLang, string> = {
  en: '/og/en.png',
  fr: '/og/fr.png',
};

export function shareCard(lang: ScreenLang) {
  return {
    src: ADDRESS[lang],
    // Everything the drawing says in words.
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
