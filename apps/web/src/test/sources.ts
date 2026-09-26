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
  /** Path under `src/`, with forward slashes: what a failure names. */
  file: string;
  text: string;
}

/** One file under `src/`, by its path from there. */
export function readSource(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

/**
 * Every source of the app under `src/`, tests excluded.
 *
 * `extensions` picks which ones: `.tsx` for the markup, both for the modules beside it.
 */
export function sources(extensions: readonly string[] = ['.ts', '.tsx']): Source[] {
  const found: Source[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const file = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(path, file);
      } else if (extensions.some((e) => entry.name.endsWith(e)) && !entry.name.includes('.test.')) {
        found.push({ file, text: readFileSync(path, 'utf8') });
      }
    }
  };
  walk(ROOT, '');
  return found;
}
