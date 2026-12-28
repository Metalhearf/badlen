// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The notes the Release job of .github/workflows/ci.yml publishes, which CONTRIBUTING.md
 * promises are generated from the commit types since the previous release. The subjects
 * below are this repository's own.
 */
const SCRIPT = new URL('../../../../tools/release-notes.mjs', import.meta.url).href;

type Notes = {
  releaseNotes(input: {
    tag: string;
    previous: string | null;
    messages: string[];
    repository: string;
    highlights?: { summary: string; highlights: string[] } | null;
  }): string;
  highlightsOf(version: string, root: string): { summary: string; highlights: string[] } | null;
  previousTag(tag: string, cwd: string): string | null;
  messagesBetween(from: string, to: string, cwd: string): string[];
};

let notes: Notes;
beforeAll(async () => {
  notes = (await import(SCRIPT)) as Notes;
});

const INTRO = `Badlen is a self-hosted, open-source personal wealth manager. Try the [demo](https://demo.badlen.fr) or read the [documentation](https://docs.badlen.fr).`;

const tail = (version: string) => `## Install

In an empty folder, with Docker and Docker Compose:

\`\`\`sh
curl -fLO https://github.com/Metalhearf/badlen/releases/download/v${version}/docker-compose.yml
curl -fL https://github.com/Metalhearf/badlen/releases/download/v${version}/example.env -o .env
# fill the three secrets in .env (POSTGRES_PASSWORD, JWT_ACCESS_SECRET, SECRET_ENCRYPTION_KEY)
docker compose up -d
\`\`\`

Both files are attached to this release and pin the image to ${version}. Details: https://docs.badlen.fr/install/requirements/

## Update

Back up the database first: https://docs.badlen.fr/administration/backups/. Then set \`BADLEN_VERSION=${version}\` in \`.env\` and run:

\`\`\`sh
docker compose pull
docker compose up -d
\`\`\`

More: https://docs.badlen.fr/administration/updating/

## Image

\`ghcr.io/metalhearf/badlen:${version}\`, for \`linux/amd64\` and \`linux/arm64\`. Check that this repository built it:

\`\`\`sh
gh attestation verify oci://ghcr.io/metalhearf/badlen:${version} --repo Metalhearf/badlen
\`\`\``;

describe('the notes of a release', () => {
  it('lists the features, fixes and performance changes since the previous tag, and nothing else', () => {
    const text = notes.releaseNotes({
      tag: 'v0.2.0',
      previous: 'v0.1.0',
      repository: 'Metalhearf/badlen',
      messages: [
        'chore: start 0.2.0',
        'feat(image): publish to GHCR for amd64 and arm64 on release tags',
        'fix(auth): serialize revocation with session, key and relay issuance',
        'build(deps): bump npm, Actions and Docker dependencies',
        'Write the year in full on month axis ticks',
        'perf(data-io): pair restored holdings through an index',
        'feat: add security headers to the public sites',
        'docs: clone with --depth 1 in the install steps',
        'fix: close the low findings of the December security audit',
        'chore: release 0.2.0',
      ],
    });

    expect(text).toBe(`${INTRO}

## Features

- **image:** publish to GHCR for amd64 and arm64 on release tags
- add security headers to the public sites

## Fixes

- **auth:** serialize revocation with session, key and relay issuance
- close the low findings of the December security audit

## Performance

- **data-io:** pair restored holdings through an index

${tail('0.2.0')}

**Full changelog:** https://github.com/Metalhearf/badlen/compare/v0.1.0...v0.2.0
`);
  });

  it('puts a breaking change first, with what its footer says, and only there', () => {
    const text = notes.releaseNotes({
      tag: 'v0.2.0',
      previous: 'v0.1.0',
      repository: 'Metalhearf/badlen',
      messages: [
        'refactor(migrations)!: drop the pre-0.1.0 baseline adoption\n\n' +
          'BREAKING CHANGE: a database from before 0.1.0 has to be updated to 0.1.0 first.',
        'feat(mail)!: let SMTP_ environment variables win over the admin screen',
        'feat(site): show the GitHub star count in the top bar',
      ],
    });

    expect(text.slice(0, text.indexOf('## Install'))).toBe(`${INTRO}

## Breaking changes

- **migrations:** drop the pre-0.1.0 baseline adoption

  a database from before 0.1.0 has to be updated to 0.1.0 first.
- **mail:** let SMTP_ environment variables win over the admin screen

## Features

- **site:** show the GitHub star count in the top bar

`);
  });

  it('prints the Highlights of the version above the generated lists', () => {
    const text = notes.releaseNotes({
      tag: 'v0.2.0',
      previous: 'v0.1.0',
      repository: 'Metalhearf/badlen',
      messages: ['feat(site): show the GitHub star count in the top bar'],
      highlights: {
        summary: 'Updating is simpler.',
        highlights: ['You update from the published image.', 'The demo starts again.'],
      },
    });

    expect(text.slice(0, text.indexOf('## Install'))).toBe(`${INTRO}

## Highlights

Updating is simpler.

- You update from the published image.
- The demo starts again.

## Features

- **site:** show the GitHub star count in the top bar

`);
  });

  it('reads the English entry of a version from the locale file, and none for a pre-release', () => {
    const root = new URL('../../../../', import.meta.url).pathname;
    const english = JSON.parse(
      readFileSync(`${root}apps/web/src/i18n/locales/en/whatsNew.json`, 'utf8'),
    ) as { releases: Record<string, { summary: string }> };
    const [version, entry] = Object.entries(english.releases)[0]!;

    expect(notes.highlightsOf(version, root)?.summary).toBe(entry.summary);
    expect(notes.highlightsOf(`${version}-rc.1`, root)).toBeNull();
  });

  it('says so when no feature, fix or performance change came since the previous tag', () => {
    const text = notes.releaseNotes({
      tag: 'v0.2.0',
      previous: 'v0.1.0',
      repository: 'Metalhearf/badlen',
      messages: ['chore: start 0.2.0', 'docs: clone with --depth 1 in the install steps'],
    });

    expect(text).toBe(`${INTRO}

No feature, fix or performance change since v0.1.0.

${tail('0.2.0')}

**Full changelog:** https://github.com/Metalhearf/badlen/compare/v0.1.0...v0.2.0
`);
  });

  it('lists nothing for the first release, which has no tag before it', () => {
    const text = notes.releaseNotes({
      tag: 'v0.1.0',
      previous: null,
      repository: 'Metalhearf/badlen',
      messages: ['feat(image): publish to GHCR for amd64 and arm64 on release tags'],
    });

    expect(text).toBe(`${INTRO}

The first release: there is no earlier one to list changes against.

${tail('0.1.0')}
`);
  });
});

describe('the previous release', () => {
  let repo: string;
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Maintainer',
        '-c',
        'user.email=maintainer@example.org',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'tag.gpgsign=false',
        ...args,
      ],
      { cwd: repo, encoding: 'utf8' },
    );
  const commit = (subject: string) => git('commit', '--quiet', '--allow-empty', '-m', subject);

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'badlen-release-notes-'));
    git('init', '--quiet');
    commit('chore: release 0.1.0');
    git('tag', 'v0.1.0');
    commit('feat(site): show the GitHub star count in the top bar');
    git('tag', 'v0.2.0-rc.1');
    commit('fix(site): name the Worker badlen-site');
    git('tag', 'v0.2.0-rc.2');
    commit('chore: release 0.2.0');
    git('tag', 'v0.2.0');
  });

  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('is the previous final release for a final one, so its notes cover the pre-releases too', () => {
    expect(notes.previousTag('v0.2.0', repo)).toBe('v0.1.0');
    expect(notes.messagesBetween('v0.1.0', 'v0.2.0', repo)).toEqual([
      'feat(site): show the GitHub star count in the top bar',
      'fix(site): name the Worker badlen-site',
      'chore: release 0.2.0',
    ]);
  });

  it('is any earlier tag for a pre-release', () => {
    expect(notes.previousTag('v0.2.0-rc.2', repo)).toBe('v0.2.0-rc.1');
  });

  it('is none for the first tag', () => {
    expect(notes.previousTag('v0.1.0', repo)).toBeNull();
  });
});
