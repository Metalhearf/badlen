// @vitest-environment node
// Reads files and calls one handler; nothing here opens a browser.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readAppVersion } from './version';
import { VersionController } from './version.controller';

/**
 * The marker a self-hosted installation reports, and the two things that can go wrong
 * with it.
 *
 * It exists because the old one could not work: the version came from
 * `git rev-parse --short HEAD` at build time and the image is built without a history,
 * so every installation of this application called itself `dev`. A committed file is what
 * survives both a build context that leaves `.git` out and a source archive that never
 * had one, and the whole point is that it is found from wherever the API happens to be
 * running from: `/app/dist` in the image, `apps/api/src` under this suite.
 *
 * The second thing it guards is the file itself. A version file nobody keeps up to date
 * lies more convincingly than `dev` did, so the format is asserted here and the release
 * job in .github/workflows/ci.yml refuses a `v*` tag that does not match it.
 */

const temporaries: string[] = [];

/** A throwaway tree with `VERSION` at its root and `levels` directories below it. */
function tree(contents: string | null, levels: number): string {
  const root = mkdtempSync(join(tmpdir(), 'badlen-version-'));
  temporaries.push(root);
  if (contents !== null) writeFileSync(join(root, 'VERSION'), contents);
  let dir = root;
  for (let i = 0; i < levels; i += 1) {
    dir = join(dir, `d${i}`);
    mkdirSync(dir);
  }
  return dir;
}

afterAll(() => {
  for (const dir of temporaries) rmSync(dir, { recursive: true, force: true });
});

describe('reading the version off the committed file', () => {
  it('finds it beside the directory it is asked from', () => {
    expect(readAppVersion(tree('1.2.3\n', 0))).toBe('1.2.3');
  });

  it('finds it several directories up, which is where every real caller sits', () => {
    // The image runs from /app/dist/version, two below the file; this suite runs from
    // the sources, five below it.
    expect(readAppVersion(tree('1.2.3\n', 2))).toBe('1.2.3');
    expect(readAppVersion(tree('1.2.3\n', 5))).toBe('1.2.3');
  });

  it('gives up rather than walking out of the deployment', () => {
    // Seven levels down is past the bound, and the answer has to be "I do not know"
    // instead of some unrelated tree's VERSION file read from higher up the disk.
    expect(readAppVersion(tree('1.2.3\n', 7))).toBeNull();
  });

  it('answers null when there is no file, and when the file says nothing', () => {
    expect(readAppVersion(tree(null, 1))).toBeNull();
    expect(readAppVersion(tree('  \n', 0))).toBeNull();
  });
});

describe('the file this repository ships', () => {
  it('holds one version and nothing else', () => {
    const version = readAppVersion(__dirname);
    expect(version).not.toBeNull();
    // Semantic versioning, with the pre-release suffix `main` carries between two
    // releases. CONTRIBUTING.md, under "Cutting a release", is where the gesture that
    // moves this number is written down.
    expect(version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/);
  });
});

describe('the route a page asks which build is being served', () => {
  it('answers the version, and forbids caching the answer', () => {
    const headers = new Map<string, string>();
    const res = { setHeader: (k: string, v: string) => headers.set(k, v) };

    const body = new VersionController().read(
      res as unknown as Parameters<VersionController['read']>[0],
    );

    expect(body.version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/);
    // A cached answer is the answer from before the update, which is the one case this
    // route exists to distinguish.
    expect(headers.get('Cache-Control')).toBe('no-store');
  });
});
