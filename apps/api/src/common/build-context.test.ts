import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

/**
 * The image is built from an amputated copy of this repository: `.dockerignore` keeps
 * the test material out of the context, so `apps/web/e2e` is simply not there while
 * Dockerfile.api compiles. A source the image compiles that reaches into an excluded
 * path therefore builds here and nowhere else, and the quality gate, which runs in a
 * complete tree, calls it green. That is how a hundred commits shipped over an image
 * that had stopped building: `src/test/routeInventory.test.ts` imports `../../e2e/routes`
 * and the web build used to typecheck the whole workspace, tests included.
 *
 * Building the image in every gate run would catch this and cost minutes. This costs
 * milliseconds and catches the same class: whatever the image compiles must resolve
 * inside the context it compiles in.
 */
const ROOT = join(__dirname, '..', '..', '..', '..');

/** A `.dockerignore` pattern, as a regexp over a repo-relative POSIX path. */
function patternToRegExp(pattern: string): RegExp {
  const body = pattern
    .replace(/\/$/, '')
    .split('/')
    .map((segment) =>
      segment === '**'
        ? '(?:[^/]+/)*[^/]+'
        : segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'),
    )
    .join('/')
    // A `**/` prefix matches at any depth, this directory included.
    .replace(/^\(\?:\[\^\/\]\+\/\)\*\[\^\/\]\+\//, '(?:[^/]+/)*');
  return new RegExp(`^${body}(?:/|$)`);
}

function contextFilter(): (path: string) => boolean {
  const lines = readFileSync(join(ROOT, '.dockerignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  const excluded = lines.filter((l) => !l.startsWith('!')).map(patternToRegExp);
  const readmitted = lines.filter((l) => l.startsWith('!')).map((l) => patternToRegExp(l.slice(1)));
  return (path) => !excluded.some((re) => re.test(path)) || readmitted.some((re) => re.test(path));
}

const inContext = contextFilter();

/**
 * Excluded from the context and still resolvable, because the image makes it itself
 * rather than carrying the host's copy: Dockerfile.api emits the Prisma contract
 * (`contract:emit`) before it compiles the API. Anything else added here has to be built
 * the same way.
 */
const REGENERATED = [/^apps\/api\/src\/prisma\/contract\.(json|d\.ts)$/];

/** Read a tsconfig, whose comments JSON.parse would choke on. */
function readTsconfig(path: string): { exclude?: string[]; include?: string[] } {
  const source = readFileSync(join(ROOT, path), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  return JSON.parse(source);
}

/**
 * What the image compiles: every tracked source under the three packages, minus what
 * their build projects leave out. The second test below is what keeps this list honest.
 */
function compiledSources(): string[] {
  const tracked = execFileSync('git', ['ls-files', '*.ts', '*.tsx'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  const testFile = /(\.test\.tsx?$)|(^apps\/web\/src\/test\/)|(^apps\/web\/e2e\/)/;
  return tracked.filter(
    (path) =>
      /^(apps\/(api|web)\/src|packages\/shared\/src)\//.test(path) &&
      !testFile.test(path) &&
      inContext(path),
  );
}

function relativeImports(source: string): string[] {
  const text = readFileSync(join(ROOT, source), 'utf8');
  return [...text.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']*)'/g)].map((m) => m[1]!);
}

/** Where a relative specifier lands, as a repo-relative path, or null when nothing does. */
function resolveImport(source: string, specifier: string): string | null {
  const base = posix.join(posix.dirname(source), specifier);
  // An ESM specifier names the emitted `.js`; the file beside it is the `.ts`.
  const stem = base.replace(/\.jsx?$/, '');
  for (const candidate of [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    `${stem}.d.ts`,
    `${stem}/index.ts`,
    `${stem}/index.tsx`,
  ]) {
    if (existsSync(join(ROOT, candidate)) && !candidate.endsWith('/')) return candidate;
  }
  return null;
}

describe('what the image build context has to carry', () => {
  it('excludes the test material it is meant to exclude', () => {
    expect(inContext('apps/web/e2e/routes.ts')).toBe(false);
    expect(inContext('apps/web/src/main.tsx')).toBe(true);
    expect(inContext('data/anything.json')).toBe(false);
  });

  it('holds every file the sources the image compiles import', () => {
    const missing: string[] = [];
    const unresolved: string[] = [];
    for (const source of compiledSources()) {
      for (const specifier of relativeImports(source)) {
        const target = resolveImport(source, specifier);
        if (!target) {
          unresolved.push(`${source} -> ${specifier}`);
          continue;
        }
        if (inContext(target)) continue;
        if (REGENERATED.some((re) => re.test(target))) continue;
        missing.push(`${source} -> ${specifier}`);
      }
    }
    // A specifier that lands nowhere was skipped silently until 2026-10-16, so the
    // guard answered green about imports it had never looked at.
    expect(unresolved).toEqual([]);
    expect(missing).toEqual([]);
  });

  it('compiles no test file, which is what makes the list above the right one', () => {
    const web = JSON.parse(readFileSync(join(ROOT, 'apps/web/package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    // `tsc -b` would build every referenced project, the specs and the e2e directory
    // included, and the e2e directory is not in the context.
    expect(web.scripts.build).toContain('-p tsconfig.app.json');
    for (const project of [
      'apps/web/tsconfig.app.json',
      'apps/api/tsconfig.build.json',
      'packages/shared/tsconfig.json',
    ]) {
      expect(readTsconfig(project).exclude, project).toEqual(
        expect.arrayContaining([expect.stringMatching(/\*\.test\.ts/)]),
      );
    }
  });
});
