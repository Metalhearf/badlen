import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Which version of Badlen this installation is running, read off the committed `VERSION`
 * file: `.dockerignore` leaves `.git` out of the build context, and a source archive
 * carries the file too. The web app reads the same file at build time
 * (apps/web/vite.config.ts); the release job refuses a `v*` tag that does not match it.
 */

/** The name of the committed file, at the repository root and, in the image, at /app. */
const FILENAME = 'VERSION';

/**
 * How far up to look for it: two levels in the container, four from a checkout's compiled
 * output, five from the sources under vitest. Bounded so a checkout nested in another
 * project never reads that project's file.
 */
const MAX_LEVELS = 6;

/** The version this installation runs, or null when there is no file to read it from. */
export function readAppVersion(from: string): string | null {
  let dir = from;
  for (let level = 0; level <= MAX_LEVELS; level += 1) {
    const candidate = join(dir, FILENAME);
    if (existsSync(candidate)) {
      // One line, trimmed; anything more tolerant would invent a format.
      const value = readFileSync(candidate, 'utf8').trim();
      return value === '' ? null : value;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}
