import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The one walk of a source tree, for the guards that still have to read one.
 *
 * Sixteen test files under this app wrote their own recursive `readdirSync`, each with its
 * own idea of which files count and which directories to skip. The quality review counted
 * thirty-one across the repository; what they cost is not the duplication but the drift,
 * since a rule enforced over one walk and not over another is a rule with a hole in it
 * that nothing names -- the DTO guard read the files called `dto.ts` and so never saw the
 * seven DTO classes declared inside a controller.
 *
 * What still reads the sources here reads them as a syntax tree (controller-routes.ts,
 * decimal-input.test.ts, valuation-currency.test.ts): a decorator is a node, a comment is
 * not, and a quote is not part of a string's value. `tree` is for the guards that ask a
 * question about files rather than about code -- which ones mention a table, which ones
 * are prose.
 *
 * The web app has its own copy, in apps/web/src/test/sources.ts: nothing under apps/web
 * can import from apps/api, and the reverse is true of everything but a path on disk.
 */
const ROOT = join(__dirname, '..');

/** Directories no walk of this repository ever has business in. */
const SKIPPED = new Set(['generated', 'node_modules', 'dist', 'dev-dist', '.git', 'coverage']);

export interface Source {
  /** Path under the walked root, with forward slashes: what a failure names. */
  file: string;
  /** Its absolute path, for a caller that has to hand it to something else. */
  path: string;
  text: string;
}

/** One file under `apps/api/src`, by its path from there. */
export function readSource(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

/** The absolute path of a file under `apps/api/src`, for the few callers that need one. */
export function sourcePath(file: string): string {
  return join(ROOT, file);
}

/** Where `apps/api/src` is, for a caller walking a sibling tree beside it. */
export const API_SRC = ROOT;

/**
 * Every file under `root`, read, with generated output and dependencies left out.
 *
 * `keep` is the one filter, applied to the path relative to `root`, so which files a guard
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

/** The hand-written sources of this API: `.ts`, tests excluded. */
export function sources(keep: (file: string) => boolean = () => true): Source[] {
  return tree(ROOT, (file) => file.endsWith('.ts') && !file.includes('.test.') && keep(file));
}
