import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tree, type Source } from './sources';

/**
 * Every version of a program written into the documentation, held against the file that
 * really pins it.
 *
 * A version in a sentence is the claim that rots in silence. Nothing in the toolchain
 * reads it: bump `postgres:18-alpine` in docker-compose.yml and the restore recipe goes
 * on telling a reader to run an 18 client against a 19 server, which `pg_dump` and `psql`
 * refuse outright, so the sentence costs them the restore it was written for. The
 * toolchain versions of the site are generated instead, from docs/src/versions.ts, and
 * leave nothing here to read; what stays written by hand is what sits inside a command a
 * reader copies, where a component reference would be prose a reader cannot run.
 *
 * So each rule below is a program named in prose next to a version, and the value it is
 * compared to is read from the manifest, the compose file or the Dockerfile rather than
 * typed here. Nothing holds a page to mentioning a version at all: the rule is that a
 * version written is a version that matches, and a page that drops one simply stops being
 * swept.
 */

const REPO = join(__dirname, '..', '..', '..', '..');

const read = (file: string) => readFileSync(join(REPO, file), 'utf8');

function pinned(file: string, re: RegExp, what: string): string {
  const found = read(file).match(re)?.[1];
  expect(found, `${file} no longer states ${what}`).toBeTruthy();
  return found!;
}

/** `24-alpine`: the tag every stage of the image is built from. */
const NODE_IMAGE_TAG = pinned('Dockerfile.api', /^FROM node:(\S+)/m, 'its base image');
/** `18-alpine`: the tag the database service of the self-hosted stack runs. */
const DB_IMAGE_TAG = pinned(
  'docker-compose.yml',
  /^ {4}image: postgres:(\S+)$/m,
  'its database image',
);
/** `22.12.0`, the floor of the `engines` range, and the exact pinned pnpm. */
const NODE_MIN = pinned('package.json', /"node": ">=(\d[\d.]*)"/, 'the Node it accepts');
const PNPM = pinned('package.json', /"packageManager": "pnpm@(\S+)"/, 'the pnpm it pins');

interface Rule {
  what: string;
  /** Captures the version as the prose writes it. */
  re: RegExp;
  expected: string;
}

const RULES: Rule[] = [
  { what: 'the application base image', re: /\bnode:([\w.-]+)/g, expected: NODE_IMAGE_TAG },
  { what: 'the database image', re: /\bpostgres:([\w.-]+)/g, expected: DB_IMAGE_TAG },
  // Two digits at most, so a port stays a port: `PostgreSQL 5432` is an address.
  {
    what: 'the database major',
    re: /\bPostgreSQL (\d{1,2})\b/g,
    expected: DB_IMAGE_TAG.split('-')[0]!,
  },
  {
    what: 'the Node floor',
    re: /\b[Nn]ode(?:\.js)?\b[`*]*\s+v?(\d+(?:\.\d+)+)/g,
    expected: NODE_MIN,
  },
  { what: 'the pnpm version', re: /\bpnpm\b[`*]*\s+v?(\d+(?:\.\d+)*)/g, expected: PNPM },
];

/** The prose a reader of this project reads: the site's two halves, and the repository's own. */
function prose(): Source[] {
  const pages = tree(join(REPO, 'docs', 'src', 'content', 'docs'), (f) => /\.mdx?$/.test(f));
  return [
    ...pages.map((p) => ({ ...p, file: `docs/src/content/docs/${p.file}` })),
    ...['README.md', '.github/CONTRIBUTING.md'].map((file) => ({
      file,
      path: join(REPO, file),
      text: read(file),
    })),
  ];
}

describe('the versions the documentation states', () => {
  const swept = prose();

  it('sweeps both halves of the site', () => {
    // A walk over a path that moved returns an empty list rather than throwing, and an
    // empty sweep passes every assertion below.
    expect(swept.length).toBeGreaterThan(100);
    expect(swept.map((s) => s.file)).toContain(
      'docs/src/content/docs/fr/docs/install/requirements.md',
    );
  });

  it.each(RULES)('writes $what as its source pins it', ({ re, expected }) => {
    const wrong: string[] = [];
    let seen = 0;
    for (const { file, text } of swept)
      for (const m of text.matchAll(re)) {
        seen += 1;
        if (m[1] !== expected)
          wrong.push(`${file}:${text.slice(0, m.index).split('\n').length} says ${m[1]}`);
      }
    expect(wrong).toEqual([]);
    expect(seen, 'the rule matches nothing at all, which is not a rule').toBeGreaterThan(0);
  });

  it('leaves the toolchain versions of the site to be generated', () => {
    // The two pages that tell a reader what to install import them from
    // docs/src/versions.ts, so neither digit is in a page's source to go stale.
    expect(read('docs/src/versions.ts')).toContain("from '../../package.json'");
    // Containment rather than equality: a page that stops importing them is the
    // regression, a fifth page that starts is the correct act.
    const generated = swept.filter((s) => s.text.includes('NODE_MIN')).map((s) => s.file);
    expect(generated).toEqual(
      expect.arrayContaining([
        'docs/src/content/docs/docs/getting-data-in/with-your-assistant.mdx',
        'docs/src/content/docs/docs/contributing/index.mdx',
        'docs/src/content/docs/fr/docs/getting-data-in/with-your-assistant.mdx',
        'docs/src/content/docs/fr/docs/contributing/index.mdx',
      ]),
    );
  });
});
