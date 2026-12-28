#!/usr/bin/env node
/**
 * The notes a release is published with, printed as Markdown: the `feat`, `fix` and `perf`
 * commits since the previous release, and the breaking ones above them, read from git.
 *
 *   node tools/release-notes.mjs v0.2.0
 *
 * The English What's new entry of a final release (apps/web/src/i18n/locales/en/whatsNew.json)
 * is printed above them as `## Highlights`.
 *
 * The `Release` job of .github/workflows/ci.yml runs it on a `v*` tag. Every other commit
 * type stays out, which is why CONTRIBUTING.md asks for the type a changelog reader needs.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const SECTIONS = [
  ['feat', 'Features'],
  ['fix', 'Fixes'],
  ['perf', 'Performance'],
];

const SUBJECT = /^(?<type>[a-z]+)(?:\((?<scope>[^)]+)\))?(?<bang>!)?: (?<summary>\S.*)$/;
const FOOTER = /^BREAKING[ -]CHANGE: *(.*)$/m;

/** A commit message's type, scope and summary, or null when its subject is not conventional. */
function parseCommit(message) {
  const [subject, ...rest] = message.trim().split('\n');
  const match = SUBJECT.exec(subject);
  if (!match) return null;
  const { type, scope, bang, summary } = match.groups;
  const footer = FOOTER.exec(rest.join('\n'));
  return {
    type,
    scope: scope ?? null,
    summary,
    breaking: bang || footer ? (footer?.[1].trim() ?? '') : null,
  };
}

const entry = ({ scope, summary }) => `- ${scope ? `**${scope}:** ` : ''}${summary}`;

/**
 * `previous` is the tag the list starts after, or null for the first release: most of the
 * commits before it carry no type, so a list of them would leave out most of the work.
 */
export function releaseNotes({ tag, previous, messages, repository, highlights = null }) {
  const blocks = [];
  if (previous === null) {
    blocks.push('The first release: there is no earlier one to list changes against.');
  } else {
    const commits = messages.map(parseCommit).filter(Boolean);
    const breaking = commits.filter((c) => c.breaking !== null);
    if (breaking.length > 0) {
      const items = breaking.map((c) => (c.breaking ? `${entry(c)}\n\n  ${c.breaking}` : entry(c)));
      blocks.push('## Breaking changes', items.join('\n'));
    }
    for (const [type, heading] of SECTIONS) {
      const listed = commits.filter((c) => c.type === type && c.breaking === null);
      if (listed.length > 0) blocks.push(`## ${heading}`, listed.map(entry).join('\n'));
    }
    if (blocks.length === 0) {
      blocks.push(`No feature, fix or performance change since ${previous}.`);
    }
  }

  const version = tag.replace(/^v/, '');
  const asset = (name) => `https://github.com/${repository}/releases/download/${tag}/${name}`;
  if (highlights) {
    blocks.unshift(
      '## Highlights',
      highlights.summary,
      highlights.highlights.map((h) => `- ${h}`).join('\n'),
    );
  }
  blocks.unshift(
    'Badlen is a self-hosted, open-source personal wealth manager. ' +
      'Try the [demo](https://demo.badlen.fr) or read the [documentation](https://docs.badlen.fr).',
  );
  blocks.push(
    '## Install',
    'In an empty folder, with Docker and Docker Compose:',
    [
      '```sh',
      `curl -fLO ${asset('docker-compose.yml')}`,
      `curl -fL ${asset('example.env')} -o .env`,
      '# fill the three secrets in .env (POSTGRES_PASSWORD, JWT_ACCESS_SECRET, SECRET_ENCRYPTION_KEY)',
      'docker compose up -d',
      '```',
    ].join('\n'),
    'Both files are attached to this release and pin the image to ' +
      `${version}. Details: https://docs.badlen.fr/install/requirements/`,
    '## Update',
    'Back up the database first: https://docs.badlen.fr/administration/backups/. Then set ' +
      `\`BADLEN_VERSION=${version}\` in \`.env\` and run:`,
    ['```sh', 'docker compose pull', 'docker compose up -d', '```'].join('\n'),
    'More: https://docs.badlen.fr/administration/updating/',
    '## Image',
    `\`ghcr.io/${repository.toLowerCase()}:${version}\`, for \`linux/amd64\` and \`linux/arm64\`. ` +
      'Check that this repository built it:',
    [
      '```sh',
      `gh attestation verify oci://ghcr.io/${repository.toLowerCase()}:${version} --repo ${repository}`,
      '```',
    ].join('\n'),
  );
  if (previous !== null) {
    blocks.push(
      `**Full changelog:** https://github.com/${repository}/compare/${previous}...${tag}`,
    );
  }
  return blocks.join('\n\n') + '\n';
}

/** The English What's new entry of a version, or null when it has none (a pre-release). */
export function highlightsOf(version, root) {
  const file = `${root}/apps/web/src/i18n/locales/en/whatsNew.json`;
  const found = JSON.parse(readFileSync(file, 'utf8')).releases?.[version];
  return found ? { summary: found.summary, highlights: Object.values(found.highlights) } : null;
}

const git = (args, cwd) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * The release this one follows. A final release follows the previous final one, so its
 * notes cover everything since then, pre-releases included; a pre-release follows any tag.
 */
export function previousTag(tag, cwd) {
  const exclude = tag.includes('-') ? [] : ['--exclude', 'v*-*'];
  try {
    return git(
      ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', ...exclude, `${tag}^`],
      cwd,
    ).trim();
  } catch {
    return null;
  }
}

/** Every commit message between two refs, oldest first. */
export function messagesBetween(from, to, cwd) {
  return git(['log', '--reverse', '--no-merges', '--format=%B%x00', `${from}..${to}`], cwd)
    .split('\0')
    .map((m) => m.trim())
    .filter(Boolean);
}

function repositoryOf(root) {
  const { repository } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
  return /github\.com\/([^/]+\/[^/.]+)/.exec(repository.url)[1];
}

if (realpathSync(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const tag = process.argv[2];
  if (!tag) {
    console.error('usage: node tools/release-notes.mjs <tag>');
    process.exit(2);
  }
  // A mistyped tag has no parent to describe either, and would print first-release notes.
  try {
    git(['rev-parse', '--verify', '--quiet', `${tag}^{commit}`], ROOT);
  } catch {
    console.error(`no tag named ${tag}: tag the release commit first`);
    process.exit(1);
  }
  const previous = previousTag(tag, ROOT);
  process.stdout.write(
    releaseNotes({
      tag,
      previous,
      messages: previous === null ? [] : messagesBetween(previous, tag, ROOT),
      repository: repositoryOf(ROOT),
      highlights: highlightsOf(tag.replace(/^v/, ''), ROOT),
    }),
  );
}
