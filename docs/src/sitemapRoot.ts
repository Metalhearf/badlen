import type { AstroIntegration } from 'astro';
import { copyFile } from 'node:fs/promises';

/**
 * `sitemap.xml`, the address crawlers ask for without being told.
 *
 * `@astrojs/sitemap` writes its index as `filenameBase` + `-index.xml`, and that suffix
 * is hard-coded (`dist/index.js` of the installed 3.7.4), so no option of the
 * integration produces an index at the plain name. Two of the three SEO tools the site
 * was run through asked for `/sitemap.xml` and concluded there was no sitemap at all.
 *
 * A `redirects` entry is the trap, not the fix: with no adapter Astro writes each one as
 * an HTML file carrying a meta refresh, so a crawler asking for XML would get HTML and
 * read the sitemap as broken, which is worse than the 404.
 *
 * So the index is copied under the second name, after the build. A copy rather than a
 * second file written from the pages: the two cannot disagree about what the site holds,
 * and both go on pointing at the same `sitemap-0.xml` with its language pairs intact.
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
