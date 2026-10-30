import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { collectRoutes } from './controller-routes';
import { tree, type Source } from './sources';

/**
 * Every `VERB /path` written in a comment or in the markdown, held against the routes
 * the decorators declare (`collectRoutes()`): nothing else notices a renamed route left
 * behind in prose. A trailing `.,;:)` belongs to the sentence, and a leading `/api` is
 * the global prefix. It checks the pointer, not what the sentence claims about it.
 */

const REPO = join(__dirname, '..', '..', '..', '..');
const SCANNED = [
  join(REPO, 'apps', 'api', 'src'),
  join(REPO, 'apps', 'web', 'src'),
  join(REPO, 'packages', 'shared', 'src'),
  join(REPO, 'docs'),
  join(REPO, 'site'),
  REPO,
];

/**
 * What git tracks, not what the disk holds: untracked notes quote routes as they were
 * being discussed.
 */
const TRACKED = new Set(
  execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .map((p) => join(REPO, p)),
);

/** Source and prose files under `dir`; not recursing for the root, whose trees are above. */
function scannable(dir: string, recurse = true): Source[] {
  return tree(
    dir,
    (file) =>
      /\.(ts|tsx|mdx?)$/.test(file) &&
      (recurse || !file.includes('/')) &&
      TRACKED.has(join(dir, file)),
  );
}

/**
 * The comment text of a file. A markdown file is prose end to end; a TypeScript file
 * yields its comments, so a route decorator or a fetch call is not read as prose.
 */
function prose({ file, text: source }: Source): { line: number; text: string }[] {
  if (/\.mdx?$/.test(file)) return [{ line: 1, text: source }];
  const out: { line: number; text: string }[] = [];
  for (const m of source.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g)) {
    out.push({ line: source.slice(0, m.index).split('\n').length, text: m[0] });
  }
  return out;
}

const CITATION = /\b(GET|POST|PATCH|PUT|DELETE)\s+(\/[A-Za-z0-9_:./{}-]*)/g;

interface Citation {
  /** Where the sentence lives, relative to the repository root. */
  where: string;
  /** The route as written, after the sentence's own punctuation is taken back. */
  route: string;
}

function citations(): Citation[] {
  const found: Citation[] = [];
  const seen = new Set<string>();
  for (const [i, dir] of SCANNED.entries()) {
    for (const source of scannable(dir, i < SCANNED.length - 1)) {
      const where = relative(REPO, source.path).split(sep).join('/');
      if (seen.has(where)) continue;
      seen.add(where);
      for (const { line, text } of prose(source)) {
        for (const m of text.matchAll(CITATION)) {
          const path = m[2]!.replace(/[.,;:)]+$/, '');
          found.push({ where: `${where}:${line}`, route: `${m[1]!} ${path}` });
        }
      }
    }
  }
  return found;
}

describe('the routes the comments name', () => {
  it('names only routes a controller really declares', () => {
    const declared = new Set(collectRoutes());
    // A walk over a moved path returns nothing rather than throwing, so pin a floor and
    // one citation known to be right before believing any absence.
    const cited = citations();
    expect(cited.length).toBeGreaterThan(25);
    expect(declared.size).toBeGreaterThan(50);
    expect(cited.map((c) => c.route)).toContain('PATCH /accounts/:id');

    const unmatched = cited.filter(({ route }) => {
      const [verb, path] = route.split(' ') as [string, string];
      const bare = path.replace(/^\/api(?=\/|$)/, '') || '/';
      return !declared.has(route) && !declared.has(`${verb} ${bare}`);
    });
    expect(unmatched.map((c) => `${c.where}  ${c.route}`)).toEqual([]);
  });

  it('names the preference route the way the controller declares it', () => {
    // The citation this guard was written for, once `PUT` on `/auth/preferences`. The
    // names are spelled apart so this comment is not the sweep's own counter-example.
    expect(collectRoutes()).toContain('PATCH /auth/me/preferences');
    expect(collectRoutes()).not.toContain('PUT /auth/preferences');

    const errors = readFileSync(join(__dirname, 'errors.test.ts'), 'utf8');
    expect(errors).toContain('PATCH /auth/me/preferences');
    expect(errors).not.toContain('PUT /auth/preferences');
  });
});
