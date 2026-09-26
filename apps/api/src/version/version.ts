import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Which version of Badlen this installation is running, read off the `VERSION` file at
 * the root of the repository.
 *
 * Not the git revision at build time: `.dockerignore` leaves `.git` out of the build
 * context, so every image and every self-hosted instance would call itself `dev` on the
 * one screen that answers which version it is running. A committed file is also what a
 * downloaded source archive carries, which a build argument passed by compose is not.
 *
 * One marker for the whole product: the web app reads the same file at build time (see
 * apps/web/vite.config.ts), the About screen shows what it read, and the update notice
 * compares it against what this route serves.
 *
 * Keeping the file honest is a human gesture, written down in CONTRIBUTING.md under
 * "Cutting a release" and checked on the day it matters, since the release job refuses a
 * `v*` tag whose name does not match it.
 */

/** The name of the committed file, at the repository root and, in the image, at /app. */
const FILENAME = 'VERSION';

/**
 * How far up to look for it. The caller passes the directory this module compiles into,
 * and the file sits at a different depth above it depending on how the API is running:
 * two levels in the container (`/app/dist/version` under `/app`), four from the compiled
 * output of a checkout, five from the sources under vitest. Six is that plus room, and
 * bounding the walk is what keeps a checkout that happens to live under some other
 * project's tree from reading that project's file.
 */
const MAX_LEVELS = 6;

/** The version this installation runs, or null when there is no file to read it from. */
export function readAppVersion(from: string): string | null {
  let dir = from;
  for (let level = 0; level <= MAX_LEVELS; level += 1) {
    const candidate = join(dir, FILENAME);
    if (existsSync(candidate)) {
      // One line, trimmed. The file holds a version and nothing else, so anything more
      // tolerant here would be inventing a format the two readers could disagree about.
      const value = readFileSync(candidate, 'utf8').trim();
      return value === '' ? null : value;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}
