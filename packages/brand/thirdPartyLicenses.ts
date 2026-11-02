import type { AstroIntegration } from 'astro';
import { copyFile } from 'node:fs/promises';

/**
 * The committed THIRD_PARTY_LICENSES.txt at the root of the repository, served at the root of
 * the site: the fonts and packages these pages carry ask for their licence to travel with
 * them. Copied after the build, so there is one file and no copy to keep in step
 * (`tools/third-party-licenses.mjs`).
 */
export function thirdPartyLicenses(): AstroIntegration {
  return {
    name: 'badlen:third-party-licenses',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        await copyFile(
          new URL('../../THIRD_PARTY_LICENSES.txt', import.meta.url),
          new URL('./THIRD_PARTY_LICENSES.txt', dir),
        );
      },
    },
  };
}
