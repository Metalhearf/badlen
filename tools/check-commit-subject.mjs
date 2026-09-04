/**
 * Refuses a commit subject longer than the limit CONTRIBUTING.md states.
 *
 * The number is 72 and the reasons are measurable rather than customary: GitHub truncates
 * a subject past 72 characters in every list it draws one in, and `git log`'s default
 * format indents the message four spaces, so 72 is what still reads whole in an 80-column
 * terminal. `git log --oneline` spends nine columns here on the abbreviated sha and its
 * space, which puts a full-length subject at 81; every terminal in use today is wider
 * than that, and the alternative is what this guard exists for: the three worst subjects
 * in this repository's history are 490, 461 and 455 characters, six wrapped lines apiece.
 *
 * Two callers, one rule:
 *
 *   node tools/check-commit-subject.mjs --file .git/COMMIT_EDITMSG   the commit-msg hook
 *   node tools/check-commit-subject.mjs --range base..head           the CI job
 *
 * A hook only guards the machine it is installed on. The range form is what covers a
 * commit that arrived another way: a rebase, a cherry-pick, a patch, a web edit, or a
 * clone where nobody ran `pnpm install`.
 *
 * What it deliberately does not judge: subjects git wrote itself. A merge, a revert and
 * an autosquash marker all quote or generate text this repository did not author, and a
 * revert of an old 455-character subject must not be blocked by a rule that arrived
 * after it. The decision of 2026-08-01 stands: the guard is for new commits, the history
 * stays as it is.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const SUBJECT_LIMIT = 72;

/** Subjects git composes on the author's behalf, which this rule has no business trimming. */
const GENERATED = [/^Merge /, /^Revert "/, /^fixup! /, /^squash! /, /^amend! /];

/**
 * The subject of a commit message as git itself reads it: the first line that is neither
 * blank nor a comment, stopping at the `--verbose` scissors so the diff git appends for
 * the editor is never mistaken for the message.
 */
export function subjectOf(message) {
  for (const line of message.split('\n')) {
    if (line.startsWith('# ------------------------ >8 ------------------------')) break;
    if (line.startsWith('#')) continue;
    if (line.trim() === '') continue;
    return line.trimEnd();
  }
  return '';
}

/** Code points, not UTF-16 units: an emoji or an accent is one character to a reader. */
const width = (subject) => [...subject].length;

/** null when the subject is acceptable, a rendered refusal when it is not. */
export function refusalFor(subject) {
  if (subject === '' || GENERATED.some((re) => re.test(subject))) return null;
  const length = width(subject);
  if (length <= SUBJECT_LIMIT) return null;

  return [
    `REFUSED: this commit subject is ${length} characters; the limit is ${SUBJECT_LIMIT}.`,
    '',
    `  ${subject}`,
    `  ${'-'.repeat(SUBJECT_LIMIT)}^ ${length - SUBJECT_LIMIT} characters over`,
    '',
    'The caret sits on the first character too many: everything from there on is what',
    'GitHub hides behind an ellipsis and what wraps in a terminal.',
    'Shorten the subject and put the detail in the body, after a blank line; the body',
    'has no limit. CONTRIBUTING.md, "Commit conventions", says where 72 comes from.',
    '',
    'To commit anyway, use git commit --no-verify.',
  ].join('\n');
}

function subjectsInRange(range) {
  // A NUL separator, because a subject can contain anything but that.
  const out = execFileSync('git', ['log', '--format=%H%x00%s%x00', '--no-merges', range], {
    encoding: 'utf8',
  });
  const parts = out.split('\0');
  const commits = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    commits.push({ sha: parts[i].trim(), subject: parts[i + 1] });
  }
  return commits;
}

function main(argv) {
  const file = argv[argv.indexOf('--file') + 1];
  const range = argv[argv.indexOf('--range') + 1];

  if (argv.includes('--file')) {
    const refusal = refusalFor(subjectOf(readFileSync(file, 'utf8')));
    if (refusal === null) return 0;
    process.stderr.write(`\n${refusal}\n\n`);
    return 1;
  }

  if (argv.includes('--range')) {
    const bad = subjectsInRange(range)
      .map(({ sha, subject }) => ({ sha, refusal: refusalFor(subject) }))
      .filter(({ refusal }) => refusal !== null);
    if (bad.length === 0) {
      process.stdout.write(`every subject in ${range} fits in ${SUBJECT_LIMIT} characters\n`);
      return 0;
    }
    for (const { sha, refusal } of bad) {
      process.stderr.write(`\n${sha.slice(0, 8)}\n${refusal}\n`);
    }
    process.stderr.write('\n');
    return 1;
  }

  process.stderr.write('usage: check-commit-subject.mjs --file <path> | --range <rev-range>\n');
  return 2;
}

// Importable by a test without running: only the direct invocation exits.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
