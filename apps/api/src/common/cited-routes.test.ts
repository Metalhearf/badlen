import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { collectRoutes } from './controller-routes';

/**
 * Every route named in prose, held against every route the API declares.
 *
 * A comment that names a route is the one kind of claim a reader acts on without
 * checking: they copy the verb and the path into a script, into an MCP call, into
 * another comment. Nothing in the toolchain looks at it. A path inside a comment is
 * a string in a language no compiler reads, so renaming a route leaves every mention
 * of the old name behind, spelled exactly as convincingly as the day it was true, and
 * a verb that was never right is indistinguishable from one that has drifted.
 *
 * This is that whole category swept at once rather than one sentence at a time. Every
 * `VERB /path` written in a comment of either app, in the shared package, or in the
 * markdown the maintainer hands to somebody scripting against the API, is looked up in
 * `collectRoutes()`, which reads the decorators themselves. A citation that matches no
 * declaration fails here, and so does a route renamed out from under a citation that
 * was correct.
 *
 * Two spellings are accepted before the lookup, because both are how the product is
 * really addressed. A trailing `.`, `,`, `;`, `:` or `)` belongs to the sentence and
 * not to the path. And a leading `/api` is the global prefix main.ts sets, so the
 * markdown that tells a reader what to curl says `/api/data/export` for the route the
 * decorators call `/data/export`; both spellings reach the same handler and both are
 * honest.
 *
 * What this cannot catch is a citation whose path exists but whose sentence describes
 * the wrong thing. It catches the pointer, not the promise, which is the same division
 * the DPE colour docblock ran into: the broken file name was the visible half and the
 * false claim about what the test asserted was the expensive one.
 */

const REPO = join(__dirname, '..', '..', '..', '..');
const SCANNED = [
  join(REPO, 'apps', 'api', 'src'),
  join(REPO, 'apps', 'web', 'src'),
  join(REPO, 'packages', 'shared', 'src'),
  join(REPO, 'docs'),
  REPO,
];

/**
 * What the repository tracks, which is not what the working directory holds. A run of
 * this mission leaves large untracked notes at the root, full of sentences quoting
 * routes as they were being discussed rather than as they are, and a walk of the disk
 * reads them as prose the maintainer published. The tracked set is the honest boundary,
 * and asking git costs one spawn.
 */
const TRACKED = new Set(
  execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .map((p) => join(REPO, p)),
);

/** Source and prose files under `dir`, skipping generated output and dependencies. */
function scannable(dir: string, recurse = true): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!recurse) continue;
      if (entry.name === 'generated' || entry.name === 'node_modules') continue;
      if (entry.name === 'dist' || entry.name === '.git') continue;
      found.push(...scannable(full));
    } else if (/\.(ts|tsx|md)$/.test(entry.name) && TRACKED.has(full)) {
      found.push(full);
    }
  }
  return found;
}

/**
 * The comment text of a file, and nothing else. A markdown file is prose end to end;
 * a TypeScript file yields its block and line comments, so a path appearing in a route
 * decorator or in a fetch call is not mistaken for something somebody wrote down.
 */
function prose(file: string): { line: number; text: string }[] {
  const source = readFileSync(file, 'utf8');
  if (file.endsWith('.md')) return [{ line: 1, text: source }];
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
    for (const file of scannable(dir, i < SCANNED.length - 1)) {
      const where = relative(REPO, file).split(sep).join('/');
      if (seen.has(where)) continue;
      seen.add(where);
      for (const { line, text } of prose(file)) {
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
    // The sweep is worthless if it reads nothing, and a walk over a path that moved
    // returns an empty list rather than throwing. So the count is pinned first, well
    // under the 40 standing today but far above zero, and one citation known to be
    // right has to be among them before any absence is believed.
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
    // The one this guard was written for. The route that stores a preference was
    // cited with the verb `PUT` on the path `/auth/preferences`, wrong in both halves
    // and wrong from the day it was written: the controller had already carried
    // `@Patch('me/preferences')` for two days. The two names are spelled apart here so
    // this comment does not become the sweep's own counter-example. Held on its own as
    // well as in the sweep, because it is the route that
    // stores a reader's language, and the middleware docblock next door sends anyone
    // asking where the locale comes from straight at it.
    expect(collectRoutes()).toContain('PATCH /auth/me/preferences');
    expect(collectRoutes()).not.toContain('PUT /auth/preferences');

    const errors = readFileSync(join(__dirname, 'errors.test.ts'), 'utf8');
    expect(errors).toContain('PATCH /auth/me/preferences');
    expect(errors).not.toContain('PUT /auth/preferences');
  });
});
