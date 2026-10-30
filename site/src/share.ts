import { mkdir, writeFile } from 'node:fs/promises';
import type { AstroIntegration } from 'astro';
import { shareCard, type Lang } from '@badlen/brand/share';

import { drawShareCard, SHIPPED } from './shareCard';

/**
 * Draws the link preview of both sites into this build, one per language, at the address
 * `@badlen/brand/share.ts` names: a drawing by `shareCard.ts` (mark, palette, type, the
 * front page's words), not a capture, since a whole interface at a card's 500 to 600 pixels
 * is unreadable. Written after the build, so nothing serves it locally. PNG: not every
 * messaging client decodes WebP.
 */
export function shareCards(): AstroIntegration {
  return {
    name: 'badlen:share-cards',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        await mkdir(new URL('./og/', dir), { recursive: true });
        for (const lang of ['en', 'fr'] as Lang[]) {
          const path = new URL(shareCard(lang).src).pathname;
          const png = await drawShareCard(lang, SHIPPED);
          await writeFile(new URL(`.${path}`, dir), png);
          logger.info(`${path} (${SHIPPED}) ${(png.length / 1024).toFixed(1)} kB`);
        }
      },
    },
  };
}
