import { readFile } from 'node:fs/promises';

/**
 * The pages a built site publishes, read from its own sitemap and the HTML the build just
 * wrote: the address, and the title and description each page ships. What `llms.txt` is
 * written from on both sites, so that a page added, renamed or dropped moves the file with
 * it. A page in the sitemap whose file cannot be read, or that carries no title, fails the
 * build: skipping it would publish a map with a hole nothing reports.
 */
export interface BuiltPage {
  address: string;
  pathname: string;
  title: string;
  description?: string;
}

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

export async function builtPages(dir: URL): Promise<BuiltPage[]> {
  const index = await readFile(new URL('./sitemap-index.xml', dir), 'utf8');
  const addresses: string[] = [];
  for (const part of locations(index)) {
    const file = new URL(`.${new URL(part).pathname}`, dir);
    addresses.push(...locations(await readFile(file, 'utf8')));
  }
  addresses.sort();

  return Promise.all(
    addresses.map(async (address) => {
      const { pathname } = new URL(address);
      const html = await readFile(new URL(`.${pathname}index.html`, dir), 'utf8');
      const title = decode(/<title>([^<]*)<\/title>/.exec(html)?.[1]?.trim() ?? '');
      if (!title) {
        throw new Error(`${pathname} is in the sitemap and its built page has no <title>.`);
      }
      const description = decode(
        /<meta name="description" content="([^"]*)"/.exec(html)?.[1]?.trim() ?? '',
      );
      return { address, pathname, title, ...(description ? { description } : {}) };
    }),
  );
}
