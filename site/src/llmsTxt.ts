import type { AstroIntegration } from 'astro';
import { writeFile } from 'node:fs/promises';

import { builtPages } from '@badlen/brand/builtPages';

import { copy } from './components/copy';

/**
 * `llms.txt` for badlen.fr, in the format docs.badlen.fr already serves (see
 * `docs/src/llmsTxt.ts` for what the file is worth). The two sentences are the front page's
 * own, and the pages are read from the built site; the three other links are the ones the
 * page itself carries.
 */
export function llmsTxt(): AstroIntegration {
  return {
    name: 'badlen:llms-txt',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const pages = await builtPages(dir);
        const { meta, hero } = copy.en;
        const file = [
          '# Badlen',
          '',
          `> ${meta.description}`,
          '',
          hero.lead.map((p) => (typeof p === 'string' ? p : Object.values(p)[0])).join(''),
          '',
          '## Pages',
          '',
          ...pages.map(
            ({ title, address, description }) =>
              `- [${title}](${address})${description ? `: ${description}` : ''}`,
          ),
          '',
          '## Elsewhere',
          '',
          '- [Documentation](https://docs.badlen.fr/llms.txt): every page of the documentation, in English and French, as Markdown',
          '- [Demo](https://demo.badlen.fr): the application in a browser, on sample data',
          '- [Source code](https://github.com/Metalhearf/badlen): the repository, open source under the GNU AGPL-3.0',
          '',
        ].join('\n');

        await writeFile(new URL('./llms.txt', dir), file);
        logger.info(`llms.txt lists ${pages.length} pages`);
      },
    },
  };
}
