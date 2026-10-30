import type { AstroIntegration } from 'astro';
import { copyFile } from 'node:fs/promises';

/**
 * `sitemap.xml`, the address crawlers ask for unprompted: `@astrojs/sitemap` hard-codes
 * the `-index.xml` suffix (3.7.4). Not a `redirects` entry, which without an adapter is an
 * HTML meta refresh a crawler reads as a broken sitemap. A copy of the index after the
 * build, so the two cannot disagree.
 */
export function sitemapRoot(): AstroIntegration {
  return {
    name: 'badlen:sitemap-root',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        await copyFile(new URL('./sitemap-index.xml', dir), new URL('./sitemap.xml', dir));
        logger.info('sitemap.xml copied from sitemap-index.xml');
      },
    },
  };
}
