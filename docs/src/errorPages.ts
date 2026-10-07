import type { AstroIntegration } from 'astro';
import { access, readdir, rename, rmdir } from 'node:fs/promises';

/**
 * The four error pages, each put where Cloudflare will look for it.
 *
 * What Cloudflare does with `not_found_handling: "404-page"` (`wrangler.jsonc`) is serve
 * the *nearest* `404.html`: it rewrites the missed address to `../404.html`, serves that
 * file if it exists, and otherwise climbs one directory and tries again, up to the root.
 * So a file at `dist/docs/404.html` answers every missing address under `/docs/`, one at
 * `dist/fr/404.html` answers `/fr/`, and the one at the root answers the rest. Four files
 * are four zones, and the whole arrangement hangs on their names.
 *
 * The name is where Astro cannot help. `build.format: 'directory'` writes every route as
 * a directory with an `index.html` inside it, and it makes exactly two exceptions, for
 * `/404` and `/500` -- the literal pathnames, matched as strings
 * (`STATUS_CODE_PAGES`, `astro/dist/core/build/common.js`). `/fr/404` is not one of them
 * and neither is `/docs/404`, so three of the four routes build as `404/index.html`,
 * which is a directory named `404` and not a file named `404.html`. Cloudflare looks for
 * the file, finds nothing, and climbs past it.
 *
 * That is the defect this repairs, and it is why the French error page has never been
 * served to anybody: it has existed and built correctly the whole time, under a name
 * nothing was asking for.
 *
 * There is no option to set instead. `build.format: 'file'` and `'preserve'` both give
 * every page of the site a `.html` address of its own -- the 110 documentation pages and
 * the two front pages included -- so either one moves 112 addresses to fix three names.
 * So the three are renamed here, after the build, which leaves every route and every
 * other file exactly as Astro wrote it.
 *
 * It is deliberately brittle. A missing `index.html` throws rather than being skipped,
 * because the failure it would otherwise hide is silent and total -- a zone whose error
 * page is absent falls back to its parent's, in the wrong dressing and possibly in the
 * wrong language, which is the state this repairs. A directory holding anything besides
 * the page it was built from throws too: the rename empties it and the empty directory is
 * removed, and `rm -r` on a directory whose contents are a surprise is how a build loses
 * a file nobody notices.
 */

/**
 * The three zones whose error page is built under the wrong name.
 *
 * The root is absent on purpose: `/404` is one of Astro's two exceptions, so
 * `src/pages/404.astro` already lands as `dist/404.html` and there is nothing to move.
 * The three that are listed are `src/pages/fr/404.astro`, `src/pages/docs/404.astro` and
 * `src/pages/fr/docs/404.astro`.
 * It is still checked below, because it is the page every other miss falls back to and a
 * build that stopped producing it would say nothing.
 */
const ZONES = ['fr', 'docs', 'fr/docs'];

export function errorPages(): AstroIntegration {
  return {
    name: 'badlen:error-pages',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        for (const zone of ZONES) {
          const built = new URL(`./${zone}/404/`, dir);
          const held = await readdir(built);
          if (held.length !== 1 || held[0] !== 'index.html') {
            throw new Error(
              `${zone}/404/ holds ${held.join(', ') || 'nothing'} rather than index.html alone; ` +
                'renaming it would lose a file.',
            );
          }
          await rename(new URL('./index.html', built), new URL(`./${zone}/404.html`, dir));
          await rmdir(built);
        }

        const served = ['404.html', ...ZONES.map((zone) => `${zone}/404.html`)];
        for (const page of served) {
          try {
            await access(new URL(`./${page}`, dir));
          } catch {
            throw new Error(`${page} was not built; the zone it serves has no error page.`);
          }
        }
        logger.info(`error pages served by proximity: ${served.join(', ')}`);
      },
    },
  };
}
