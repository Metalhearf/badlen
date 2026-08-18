import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Which version of Badlen this installation is running, read off the `VERSION` file at
 * the root of the repository.
 *
 * Not `git rev-parse --short HEAD` evaluated at build time: that works on a checkout and
 * nowhere else, because `.dockerignore` leaves `.git` out of the build context on
 * purpose. Every image built from this repository would call itself `dev`, and so would
 * every instance anybody self-hosts, on the one screen that answers "which version are
 * you running".
 *
 * A file that is committed is what a downloaded archive carries too, which a build
 * argument passed by compose is not: somebody who unpacks a source tarball has no git
 * history and no compose file of ours, and must still end up with a truthful figure.
 * That is why this is a file and not a stamp applied at build time.
 *
 * There is one such marker for the whole product. The web app reads the same file at
 * build time (see apps/web/vite.config.ts), the About screen shows what it read, and the
 * update notice compares it against what this route serves. Two notions of version would
 * disagree the first day one of them was forgotten.
 *
 * How the file is kept honest is a human gesture, written down in CONTRIBUTING.md under
 * "Cutting a release", and checked on the day it matters: the release job in
 * .github/workflows/ci.yml refuses a `v*` tag whose name does not match this file.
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
