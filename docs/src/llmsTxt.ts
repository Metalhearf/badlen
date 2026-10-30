import type { AstroIntegration } from 'astro';
import { readFile, writeFile } from 'node:fs/promises';

/**
 * `llms.txt`: every address of this site, with the title and the description each page
 * already carries, in one plain-text file at the root.
 *
 * ## Why it is here at all, stated honestly
 *
 * The evidence that any machine reads this file is thin. It is a convention proposed by
 * one person (llmstxt.org), no major crawler has committed to it, and Google has said in
 * so many words that it does not read it. It is here because it costs nothing to keep
 * correct, and only on that condition: a file written by hand would be a list of pages
 * that stopped being true at the next rename, published at the root of the site under a
 * name that claims to be a map of it. That is worse than no file.
 *
 * ## So it is not written by hand
 *
 * It is written from the sitemap, after the build, from the files the build just wrote.
 * Not from a list of pages kept beside it and not from the content collection: the sitemap
 * is what the site already publishes as its own index, and reading that one file is what
 * makes it impossible for the two to disagree. A page added, renamed or dropped moves both
 * or neither.
 *
 * The title and the description of each entry are read back out of the built HTML, which
 * is the same reasoning one level down: they are whatever the page actually ships, rather
 * than a second copy of a frontmatter field.
 *
 * It is as brittle as `@badlen/brand/errorPages.ts` and for the same reason: a page in the
 * sitemap whose file cannot be read, or that carries no title, fails the build. Skipping
 * it would publish a map of the site with a hole in it that nothing would ever report.
 */

/** `<loc>https://…</loc>`, which is all this reads out of a sitemap. */
function locations(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => decode(match[1]!));
}

/** The five entities Astro and the sitemap escape on the way out. */
function decode(text: string): string {
  return text.replace(
    /&(amp|lt|gt|quot|#39);/g,
    (_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[name] ?? _,
  );
}

function titleOf(html: string): string | undefined {
  return decode(/<title>([^<]*)<\/title>/.exec(html)?.[1]?.trim() ?? '') || undefined;
}

function descriptionOf(html: string): string | undefined {
  const tag = /<meta name="description" content="([^"]*)"/.exec(html);
  return decode(tag?.[1]?.trim() ?? '') || undefined;
}

export function llmsTxt(): AstroIntegration {
  return {
    name: 'badlen:llms-txt',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const index = await readFile(new URL('./sitemap-index.xml', dir), 'utf8');
        const addresses: string[] = [];
        for (const part of locations(index)) {
          const file = new URL(`.${new URL(part).pathname}`, dir);
          addresses.push(...locations(await readFile(file, 'utf8')));
        }
        addresses.sort();

        // The two halves of the site, told apart the way every other part of this project
        // tells them apart: by the locale segment of the address.
        const halves: Record<string, string[]> = { English: [], Français: [] };
        let summary: string | undefined;

        for (const address of addresses) {
          const { pathname } = new URL(address);
          const html = await readFile(new URL(`.${pathname}index.html`, dir), 'utf8');
          const title = titleOf(html);
          if (!title) {
            throw new Error(`${pathname} is in the sitemap and its built page has no <title>.`);
          }
          const description = descriptionOf(html);
          if (pathname === '/introduction/') summary = description;
          halves[pathname.startsWith('/fr/') ? 'Français' : 'English']!.push(
            `- [${title}](${address})${description ? `: ${description}` : ''}`,
          );
        }

        if (!summary) {
          throw new Error('The introduction is not in the sitemap, or carries no description.');
        }

        const file = [
          '# Badlen',
          '',
          `> ${summary}`,
          '',
          'Every page of docs.badlen.fr, in both languages it is published in. Generated from the',
          "site's own sitemap at build time; each entry carries the page's own title and",
          'description.',
          '',
          ...Object.entries(halves).flatMap(([half, entries]) => [
            `## ${half}`,
            '',
            ...entries,
            '',
          ]),
        ].join('\n');

        await writeFile(new URL('./llms.txt', dir), file);
        logger.info(`llms.txt lists ${addresses.length} pages`);
      },
    },
  };
}
