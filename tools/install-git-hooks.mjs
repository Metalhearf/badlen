/**
 * Points this repository's `core.hooksPath` at `.githooks`, so the commit-subject guard
 * arrives with the clone rather than with the discipline of the person who wrote it.
 *
 * Run by the root `prepare` script, which pnpm and npm both invoke at the end of an
 * install. That is the whole installation: `pnpm install` and the hook is armed.
 *
 * The one thing worth being careful about is what `core.hooksPath` costs. It replaces
 * hooks rather than adding to them, so setting it disables anything the machine had
 * configured globally. The maintainer's machine has exactly that: a global hooks
 * directory whose pre-commit and pre-push refuse a commit authored by anyone but the
 * project's public GitHub identity. Overwriting the setting in silence would disarm it.
 *
 * So the value that was there is recorded first, in `badlen.hooksPath.inherited`, and
 * `.githooks/delegate.sh` hands every hook over to it. Both guards then run, in that
 * order. If the inherited directory holds a hook this repository has no shim for, the
 * warning below names it: that hook would stop running, and adding a shim beside the
 * other three is the fix.
 *
 * Nothing outside the repository is written. `git config --local` only ever touches this
 * repository's own config file, never the user's `~/.gitconfig`. (In a linked worktree
 * that file is the one shared by every worktree, which is the right place for it: the
 * hooks are the repository's, not one checkout's.)
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const HOOKS_DIR = '.githooks';
const SHIMMED = ['commit-msg', 'pre-commit', 'pre-push'];

/** The trimmed stdout of a git command, or null when git exits non-zero. */
function git(...args) {
  try {
    const stdio = ['ignore', 'pipe', 'ignore'];
    return execFileSync('git', args, { encoding: 'utf8', stdio }).trim();
  } catch {
    return null;
  }
}

const say = (line) => process.stdout.write(`${line}\n`);

// A source tarball, or an install run somewhere that is not a checkout at all. Nothing to
// arm and nothing to complain about.
if (git('rev-parse', '--git-dir') === null) {
  process.exit(0);
}

const current = git('config', '--get', 'core.hooksPath');

if (current === HOOKS_DIR) {
  // Already ours. Re-running an install must not record `.githooks` as its own
  // predecessor, which would make every hook call itself.
  say(`git hooks: core.hooksPath already points at ${HOOKS_DIR}`);
} else {
  if (current) {
    git('config', '--local', 'badlen.hooksPath.inherited', current);
    say(`git hooks: ${current} was already set; ${HOOKS_DIR} now runs first and delegates to it`);
  } else {
    git('config', '--local', '--unset', 'badlen.hooksPath.inherited');
  }
  git('config', '--local', 'core.hooksPath', HOOKS_DIR);
  say(`git hooks: core.hooksPath -> ${HOOKS_DIR} (commit subject length, CONTRIBUTING.md)`);
}

// A checkout from an archive, or a filesystem that lost the mode bits, would leave these
// unexecutable and git would skip them without a word.
for (const name of SHIMMED) {
  const path = join(HOOKS_DIR, name);
  if (existsSync(path)) chmodSync(path, 0o755);
}

// The half that cannot be inferred: a hook the inherited directory holds and this one
// does not would simply stop running.
const inherited = git('config', '--get', 'badlen.hooksPath.inherited');
if (inherited && existsSync(inherited)) {
  const orphans = readdirSync(inherited)
    .filter((name) => !name.endsWith('.sample'))
    .filter((name) => !SHIMMED.includes(name))
    .filter((name) => {
      try {
        return (statSync(join(inherited, name)).mode & 0o111) !== 0;
      } catch {
        return false;
      }
    });
  if (orphans.length > 0) {
    say(`git hooks: WARNING ${inherited} also holds ${orphans.join(', ')}, which ${HOOKS_DIR}`);
    say('git hooks: does not shim and which will therefore no longer run. Add a shim for');
    say(`git hooks: each beside ${HOOKS_DIR}/pre-commit, which is two lines of delegation.`);
  }
}
