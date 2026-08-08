import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';

/**
 * The check that says out loud when this process is no longer the code on disk.
 *
 * An instance once served eight-hour-old code for a working day. The compiled files
 * under `dist/` carried the current minute, the process serving them was from the
 * evening before, and every change made in between was compiled and never run. A
 * developer testing his change sees the old behaviour and concludes his code is wrong.
 *
 * The mechanism, reproduced: `nest start --watch` spawned its server through a
 * `/bin/sh -c` wrapper, so the pid the CLI held was the shell's and not the server's.
 * Its signal handler forwards SIGINT and SIGTERM to that pid alone, so stopping the
 * watcher killed the shell and orphaned the server, which kept the port. Every later
 * start then compiled cleanly and died on EADDRINUSE, while the orphan went on
 * answering with whatever it had loaded at the moment it was orphaned. Two changes
 * outside this file close that path and stop it hiding:
 *
 *   - `--no-shell` on the dev script (apps/api/package.json) drops the wrapper, so the
 *     pid the CLI signals is the server itself and stopping the watcher stops it.
 *   - `preserveWatchOutput` (tsconfig.json) stops the compiler clearing the terminal on
 *     every file change, which is what wiped the refusal each restart printed. That
 *     erasing is the whole reason a loud failure read as a silent one.
 *
 * This file is what remains once those are fixed, and it is deliberately a signal and
 * not a repair. The restart is fire and forget however the child is spawned: nothing
 * confirms it died, nothing confirms the replacement came up, and a watchdog that
 * restarted the process itself would be a second supervisor arguing with the first. So
 * the guarantee here is narrow and cheap: whatever the reason, a rebuild this process
 * failed to become gets exactly one line saying so.
 *
 * Cost: a walk of `dist/` every ten seconds, a few hundred stat calls, on an unref'd
 * timer that never holds the process open. Development only, armed from main.ts.
 */

/** How often the build on disk is compared against the process running it. */
const CHECK_INTERVAL_MS = 10_000;

/**
 * How long a newer build has to go unanswered before it counts as ignored.
 *
 * A healthy restart is a race this check has to lose: the emit lands and roughly a
 * second later this process is killed for it. Without the delay the ten-second tick
 * would sometimes fire inside that second and call an ordinary restart a failure.
 * Thirty seconds is far longer than a restart takes here, and still short enough that
 * the line arrives while the developer is looking at the change he just saved.
 */
const IGNORED_AFTER_MS = 30_000;

/**
 * The most recent moment anything was compiled into `dir`, or 0 when the answer cannot
 * be read.
 *
 * Reading it is a race the walk has to survive rather than win: `nest build` in another
 * terminal deletes this whole directory before writing it again, so a file listed a
 * moment ago can be gone by the time it is stat'd. This runs on a timer inside the
 * server, where a thrown error would take the process down, which is the opposite of
 * what a check for a dead process should do. A tick that cannot read gives no reading;
 * the next one, ten seconds later, will.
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
  // One line per ignored rebuild, not one per tick: the point is to name each change
  // that was lost, and a line repeated every ten seconds is the noise a reader learns
  // to skip past.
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
