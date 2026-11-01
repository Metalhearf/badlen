import type { AstroIntegration } from 'astro';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { builtPages } from '@badlen/brand/builtPages';
import { optOutNotes, privacy, type Piece } from '@badlen/brand/privacy';

import { sections } from './sections';
import { NODE_MIN, PNPM_VERSION } from './versions';

const SOURCES = new URL('./content/docs/', import.meta.url);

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
 * ## And the same pages as Markdown
 *
 * `llms-full.txt` holds the text of every page, and each page is also served as Markdown at
 * its own address followed by `index.md`. Both are cut from the page's source file, not
 * from the HTML: the components the pages use (`Aside`, `Steps`, `Tabs`, `Screenshot`…) are
 * rewritten as plain Markdown by `markdownOf`, which throws on any component it does not
 * know, so a new one cannot ship as stray tags in a file read by a machine.
 *
 * It is as brittle as `@badlen/brand/errorPages.ts` and for the same reason: a page in the
 * sitemap whose file cannot be read, or that carries no title, fails the build. Skipping
 * it would publish a map of the site with a hole in it that nothing would ever report.
 */

/** The page's source file, found from its address; the build fails when there is none. */
async function sourceOf(pathname: string): Promise<{ text: string; url: URL }> {
  const stem = pathname.replace(/^\/|\/$/g, '');
  const names = stem
    ? [`${stem}.mdx`, `${stem}.md`, `${stem}/index.mdx`, `${stem}/index.md`]
    : ['index.mdx'];
  for (const name of names) {
    const url = new URL(name, SOURCES);
    const text = await readFile(url, 'utf8').catch(() => undefined);
    if (text !== undefined) return { text, url };
  }
  throw new Error(`${pathname} is in the sitemap and has no source file under src/content/docs.`);
}

const pieceText = (pieces: Piece[]): string =>
  pieces
    .map((p) =>
      typeof p === 'string'
        ? p
        : 'strong' in p
          ? `**${p.strong}**`
          : 'code' in p
            ? `\`${p.code}\``
            : `[${p.link}](${p.href})`,
    )
    .join('');

/** The privacy page's text as Markdown, the way `PrivacyBody.astro` draws it. */
function privacyMarkdown(lang: 'en' | 'fr'): string[] {
  const c = privacy[lang];
  const out = [c.lead, '', c.measured, ''];
  for (const s of c.sections) {
    out.push(`## ${s.title}`, '');
    for (const line of s.body) out.push(pieceText(line), '');
    for (const i of s.items ?? []) out.push(`- \`${i.key}\` (${i.life}): ${i.what}`);
    if (s.items) out.push('');
    if (s.tail) out.push(pieceText(s.tail), '');
    for (const b of s.bullets ?? []) out.push(`- ${b}`);
    if (s.bullets) out.push('');
    if (s.optOut) out.push(pieceText(optOutNotes.docs[lang]), '');
    if (s.link) out.push(`[${s.link.label}](${s.link.href})`, '');
  }
  return out;
}

const NOTE_LABELS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  caution: 'Caution',
  danger: 'Danger',
};

/**
 * One page's body as plain Markdown: no frontmatter, imports or components. Fenced code is
 * left as written. Links to the site become absolute, the file being read away from it.
 */
async function markdownOf(pathname: string, origin: string): Promise<string> {
  const { text, url } = await sourceOf(pathname);
  let body = text.replace(/^---\n[\s\S]*?\n---\n/, '');

  // `import x from '…?raw'` feeds a `<Code code={x} />`: the file itself, as a fence.
  for (const [, name, path] of body.matchAll(/^import (\w+) from '([^']+)\?raw';?$/gm)) {
    const raw = await readFile(new URL(path!, url), 'utf8');
    body = body.replace(
      new RegExp(`<Code code=\\{${name}\\} lang="([^"]*)"[^>]*/>`),
      (_, lang: string) => `\`\`\`${lang}\n${raw.trimEnd()}\n\`\`\``,
    );
  }
  body = body
    .replace(/^import [^\n]*;?$/gm, '')
    .replace(/<Screenshot[^>]*?alt="([^"]*)"[^>]*\/>/g, '*Screenshot: $1*')
    .replace(/\{NODE_MIN\}/g, NODE_MIN)
    .replace(/\{PNPM_VERSION\}/g, PNPM_VERSION);

  let fenced = false;
  const lines: string[] = [];
  for (const line of body.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    if (fenced || /^\s*```/.test(line)) {
      lines.push(line);
      continue;
    }
    if (line.trim() === '<PrivacyBody />') {
      lines.push(...privacyMarkdown(pathname.startsWith('/fr/') ? 'fr' : 'en'));
      continue;
    }
    if (line.trim() === '<SectionGrid />') {
      const prefix = pathname.startsWith('/fr/') ? '/fr' : '';
      for (const { href, en, fr } of sections) {
        const [title, text] = prefix ? fr : en;
        lines.push(`- [${title}](${prefix}${href}): ${text}`);
      }
      continue;
    }
    const aside = /^(\s*)<Aside(?: type="(\w+)")?(?: title="([^"]*)")?>$/.exec(line);
    const directive = /^(\s*):::(\w+)(?:\[(.*)\])?$/.exec(line);
    const labelled = aside ?? directive;
    const tabItem = /^(\s*)<(?:TabItem label|Card title)="([^"]*)"[^>]*>$/.exec(line);
    if (labelled) {
      const [, indent, type = 'note', title] = labelled;
      lines.push(`${indent}**${NOTE_LABELS[type] ?? 'Note'}${title ? `: ${title}` : ''}**`);
    } else if (tabItem) {
      lines.push(`${tabItem[1]}**${tabItem[2]}**`);
    } else if (
      /^\s*(<\/?(Aside|Steps|Tabs|TabItem|CardGrid|Card)\b[^>]*>|<(Gallery|DemoButton) \/>|:::|\{\/\*.*\*\/\})\s*$/.test(
        line,
      )
    ) {
      continue;
    } else {
      if (/<\/?[A-Z]|\{[A-Za-z_]+\}/.test(line.replace(/`[^`]*`/g, ''))) {
        throw new Error(`${pathname}: markdownOf does not know how to write "${line.trim()}".`);
      }
      lines.push(line.replace(/\]\(\/(?!\/)/g, `](${origin}/`));
    }
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function llmsTxt(): AstroIntegration {
  return {
    name: 'badlen:llms-txt',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const pages = await builtPages(dir);

        // The two halves of the site, told apart the way every other part of this project
        // tells them apart: by the locale segment of the address.
        const halves: Record<string, string[]> = { English: [], Français: [] };
        const full: string[] = [];
        let summary: string | undefined;

        for (const { address, pathname, title, description } of pages) {
          if (pathname === '/introduction/') summary = description;
          const markdown = `# ${title}\n\n${description ? `> ${description}\n\n` : ''}Source: ${address}\n\n${await markdownOf(pathname, new URL(address).origin)}\n`;
          await mkdir(new URL(`.${pathname}`, dir), { recursive: true });
          await writeFile(new URL(`.${pathname}index.md`, dir), markdown);
          full.push(markdown);
          halves[pathname.startsWith('/fr/') ? 'Français' : 'English']!.push(
            `- [${title}](${address}index.md)${description ? `: ${description}` : ''}`,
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
          'Every page of docs.badlen.fr, in both languages it is published in, each linked as',
          'Markdown (the page as it is, at its address without `index.md`). The text of all of',
          'them in one file: [llms-full.txt](https://docs.badlen.fr/llms-full.txt). Generated from',
          "the site's own sitemap at build time; each entry carries the page's own title and",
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
        await writeFile(new URL('./llms-full.txt', dir), `${full.join('\n---\n\n')}`);
        logger.info(`llms.txt lists ${pages.length} pages`);
      },
    },
  };
}
