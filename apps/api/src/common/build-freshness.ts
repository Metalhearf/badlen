import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';

/**
 * The check that says out loud when this process is no longer the code on disk: a
 * developer testing a change against an orphaned server sees the old behaviour and
 * concludes their code is wrong.
 *
 * Deliberately a signal and not a repair. The watcher's restart is fire and forget:
 * nothing confirms the old process died or the new one came up, and a watchdog that
 * restarted the process itself would be a second supervisor arguing with the first. So a
 * rebuild this process failed to become gets exactly one line saying so.
 *
 * Two settings outside this file keep such a failure from hiding: `--no-shell` on the dev
 * script, so the pid the CLI signals is the server rather than a wrapper shell, and
 * `preserveWatchOutput`, so the compiler stops clearing the terminal over the refusal each
 * restart printed.
 *
 * Costs a walk of `dist/` every ten seconds, on an unref'd timer. Development only.
 */

/** How often the build on disk is compared against the process running it. */
const CHECK_INTERVAL_MS = 10_000;

/**
 * How long a newer build has to go unanswered before it counts as ignored. A healthy
 * restart is a race this check has to lose, so the delay has to be longer than a restart
 * takes and short enough that the line arrives while the developer is still looking at
 * the change they saved.
 */
const IGNORED_AFTER_MS = 30_000;

/**
 * The most recent moment anything was compiled into `dir`, or 0 when the answer cannot be
 * read. A build in another terminal deletes the directory before writing it again, so a
 * file listed a moment ago can be gone by the time it is stat'd; this runs on a timer
 * inside the server, where a throw would take the process down. A tick that cannot read
 * gives no reading, and the next one will.
 */
export function newestEmitTime(dir: string): number {
  let newest = 0;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
      const { mtimeMs } = statSync(join(entry.parentPath, entry.name));
      if (mtimeMs > newest) newest = mtimeMs;
    }
  } catch {
    return 0;
  }
  return newest;
}

/** A duration a reader can act on, rather than a count of milliseconds. */
function ago(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * What to say about a build newer than the process serving it, or null when there is
 * nothing to say: the build is ours, or it is too fresh to distinguish from a restart
 * already under way.
 */
export function ignoredRebuild(newestEmit: number, startedAt: number, now: number): string | null {
  if (newestEmit <= startedAt) return null;
  if (now - newestEmit < IGNORED_AFTER_MS) return null;
  return (
    `Serving stale code. dist/ was recompiled ${ago(now - newestEmit)} ago and this ` +
    `process has been running ${ago(now - startedAt)} without restarting for it, so ` +
    `every change since then is on disk and not in memory. The watcher compiled it and ` +
    `failed to restart the server: stop the dev server and start it again.`
  );
}

/**
 * Arms the check over the directory this process was compiled into.
 *
 * `startedAt` is taken from the uptime rather than from the moment of the call, so a
 * slow boot cannot make a build that predates the process look newer than it.
 */
export function watchBuildFreshness(distDir: string): void {
  const logger = new Logger('BuildFreshness');
  const startedAt = Date.now() - process.uptime() * 1000;
  // One line per ignored rebuild, not one per tick: a line repeated every ten seconds is
  // noise a reader learns to skip past.
  let reported = 0;

  const timer = setInterval(() => {
    const newestEmit = newestEmitTime(distDir);
    if (newestEmit <= reported) return;
    const warning = ignoredRebuild(newestEmit, startedAt, Date.now());
    if (!warning) return;
    reported = newestEmit;
    logger.error(warning);
  }, CHECK_INTERVAL_MS);

  timer.unref();
}
