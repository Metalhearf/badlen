#!/usr/bin/env node
/**
 * The formatter for the documentation site's `.mdx` pages.
 *
 * Prettier formats every other file of this repository and cannot format these: its `mdx`
 * parser reads MDX 1 and the site is built with MDX 3, so it turns a two-line expression
 * comment into emphasis and walks a component indented inside a list item one level deeper
 * on every pass, until `pnpm docs build` refuses the page. That is why the repository's
 * format glob leaves `.mdx` out, and why the 74 pages were covered by nothing.
 *
 * The chain below is the one MDX 3 is defined by and the one `satteri`, the engine Astro 7
 * builds these pages with, implements. A page that does not parse fails here rather than
 * being written back unchanged, which is what makes `--check` a gate.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { remark } from 'remark';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMdx from 'remark-mdx';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

/**
 * A line ending inside a code span is a space once rendered, but the mdast node keeps the
 * source's own indentation after it. Written back inside anything indented -- a list item,
 * a `<TabItem>` -- that indentation is added to again, and the page grows a level on every
 * pass instead of settling. Folding the span onto one line is what makes it settle.
 */
const foldCodeSpans = () => (tree) => {
  const fold = (node) => {
    if (node.type === 'inlineCode') node.value = node.value.replace(/\r?\n[ \t]*/g, ' ');
    for (const child of node.children ?? []) fold(child);
  };
  fold(tree);
};

// Matching .prettierrc.json, so a page reads like every other file of the repository.
const processor = remark()
  .data('settings', { bullet: '-' })
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkMdx, { printWidth: 100 })
  .use(foldCodeSpans);

// Untracked pages too: a page written and not yet added is one `pnpm format` has to reach.
const pages = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '*.mdx'],
  { cwd: REPO, encoding: 'utf8' },
)
  .split('\n')
  .filter(Boolean);

const unparsed = [];
const changed = [];

for (const page of pages) {
  const path = join(REPO, page);
  const source = readFileSync(path, 'utf8');
  let formatted;
  try {
    formatted = String(processor.processSync(source));
  } catch (error) {
    unparsed.push(`${page}: ${error.message}`);
    continue;
  }
  if (formatted === source) continue;
  changed.push(page);
  if (!check) writeFileSync(path, formatted);
}

for (const line of unparsed) console.error(`invalid MDX ${line}`);
if (changed.length > 0) {
  console.log(check ? 'Pages not formatted:' : 'Formatted:');
  for (const page of changed) console.log(`  ${page}`);
}
if (unparsed.length > 0 || (check && changed.length > 0)) process.exit(1);
