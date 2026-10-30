import type { AstroIntegration } from 'astro';
import { access, readdir, rename, rmdir } from 'node:fs/promises';

/**
 * Each site's two error pages, each put where Cloudflare will look for it: with
 * `not_found_handling: "404-page"` (`wrangler.jsonc`) it serves the *nearest* `404.html`,
 * climbing one directory at a time, so `/404.html` answers the English half and
 * `/fr/404.html` the French one.
 *
 * `build.format: 'directory'` writes only the literal `/404` and `/500` as files
 * (`STATUS_CODE_PAGES`, `astro/dist/core/build/common.js`); `/fr/404` builds as
 * `fr/404/index.html`, which Cloudflare climbs past. `'file'` or `'preserve'` would move
 * every address to fix one name, so it is renamed after the build.
 *
 * Deliberately brittle: a missing page or a directory holding anything else throws, since
 * the failure would be silent (a zone falling back to its parent's page) and `rm -r` on a
 * surprise is how a file gets lost.
 */

/**
 * The zone built under the wrong name; the root already lands as `dist/404.html`, and is
 * still checked below, since every other miss falls back to it.
 */
const ZONES = ['fr'];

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
