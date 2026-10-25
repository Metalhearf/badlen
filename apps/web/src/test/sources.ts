import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The one walk of `apps/web/src`, for the tests that still read it: the stylesheet and
 * the locales, which are data. Rules about code shape live in `tools/eslint-rules`, on
 * the syntax tree.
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

/** Every file under `root`, read, dependencies and build output left out; `keep` filters. */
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

/** Every source of the app under `src/`, tests excluded, of the given extensions. */
export function sources(extensions: readonly string[] = ['.ts', '.tsx']): Source[] {
  return tree(ROOT, (file) => extensions.some((e) => file.endsWith(e)) && !file.includes('.test.'));
}

/** Where `apps/web/src` is, for a caller walking a sibling tree beside it. */
export const WEB_SRC = ROOT;
