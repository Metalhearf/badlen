import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The one walk of `apps/api/src`, for the guards that still have to read it.
 *
 * Sixteen test files under this app wrote their own recursive `readdirSync`, each with its
 * own idea of which files count and which directories to skip. The quality review counted
 * them across the repository; what they cost is not the duplication but the drift, since a
 * rule enforced over one walk and not over another is a rule with a hole in it that
 * nothing names -- the DTO guard read files called `dto.ts` and missed the seven DTO
 * classes declared inside controllers.
 *
 * What still reads the sources here reads them as a syntax tree (see controller-routes.ts
 * and common/decimal-input.test.ts): a decorator is a node, a comment is not, and a quote
 * is not part of a string's value.
 */
const ROOT = join(__dirname, '..');

export interface Source {
  /** Path under `src/`, with forward slashes: what a failure names. */
  file: string;
  text: string;
}

/** One file under `src/`, by its path from there. */
export function readSource(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

/** The absolute path of a file under `src/`, for the few callers that need one. */
export function sourcePath(file: string): string {
  return join(ROOT, file);
}

/**
 * Every hand-written source of the API, tests and the generated Prisma client excluded.
 *
 * `keep` narrows it where a guard is about one family of files, so the walk stays one walk
 * and the filter stays visible at the call site.
 */
export function sources(keep: (file: string) => boolean = () => true): Source[] {
  const found: Source[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const file = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name !== 'generated' && entry.name !== 'node_modules') walk(path, file);
      } else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.') && keep(file)) {
        found.push({ file, text: readFileSync(path, 'utf8') });
      }
    }
  };
  walk(ROOT, '');
  return found;
}
