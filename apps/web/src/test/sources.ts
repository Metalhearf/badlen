import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The one walk of `apps/web/src`, for the tests that still have to read it.
 *
 * Thirty-one test files wrote their own recursive `readdirSync` -- each with its own idea
 * of which extensions count, whether a `.test.` file is one of them, and which directories
 * to skip. The quality review counted them; what they cost is not the duplication but the
 * drift, since a rule enforced over one walk and not over another is a rule with a hole in
 * it that nothing names.
 *
 * Most of what read the sources as text has moved: a rule about the shape of the code is a
 * rule in `tools/eslint-rules`, which reads the syntax tree and so cannot be fooled by a
 * comment or by a change of quote, and a rule about behaviour is a test that renders. What
 * is left here reads the app's own stylesheet and its locales, which are data rather than
 * code, and it reads them through this.
 */
const ROOT = join(__dirname, '..');

export interface Source {
  /** Path under the walked root, with forward slashes: what a failure names. */
  file: string;
  /** Its absolute path, for a caller that has to hand it to something else. */
  path: string;
  text: string;
}

/** One file under `src/`, by its path from there. */
export function readSource(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

/** Directories no walk of this app ever has business in. */
const SKIPPED = new Set(['node_modules', 'dist', 'dev-dist', 'coverage']);

/**
 * Every file under `root`, read, with dependencies and build output left out.
 *
 * `keep` is the one filter, applied to the path relative to `root`, so which files a test
 * is about stays written at its own call site instead of inside a walk of its own.
 */
export function tree(root: string, keep: (file: string) => boolean = () => true): Source[] {
  const found: Source[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const file = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED.has(entry.name)) walk(path, file);
      } else if (keep(file)) {
        found.push({ file, path, text: readFileSync(path, 'utf8') });
      }
    }
  };
  walk(root, '');
  return found.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * Every source of the app under `src/`, tests excluded.
 *
 * `extensions` picks which ones: `.tsx` for the markup, both for the modules beside it.
 */
export function sources(extensions: readonly string[] = ['.ts', '.tsx']): Source[] {
  return tree(ROOT, (file) => extensions.some((e) => file.endsWith(e)) && !file.includes('.test.'));
}

/** Where `apps/web/src` is, for a caller walking a sibling tree beside it. */
export const WEB_SRC = ROOT;
