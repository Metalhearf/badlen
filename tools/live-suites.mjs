/**
 * Runs every `*.live.test.ts` the way the `Against a real database` job runs them, on a
 * PostgreSQL of your own.
 *
 * These suites are the half of the gate `pnpm test` cannot reach: without `LIVE_DB_URL`
 * each one calls `describe.skipIf` on itself, reports as skipped and says nothing
 * further, so a red one stays green locally until CI says otherwise. The arrangement that
 * runs them lives in ci.yml, and reconstructing it by hand costs more than pushing and
 * waiting.
 *
 * So this is that arrangement, executable:
 *
 *   - one server, three databases, each created by the `prisma migrate deploy` pointed
 *     at it (cheaper than a container apiece, and it needs no client tool here);
 *   - the suite list is found on disk rather than written down, because a list written
 *     down is how a suite comes to run nowhere at all;
 *   - `--no-file-parallelism`, since two of these files hold wall-clock budgets and this
 *     machine has two cores;
 *   - `src/data-io/roundtrip.live.test.ts` twice, into two databases, because its
 *     seeding phase and its restoring phase both create the same unique email;
 *   - and the guard that job ends on, because the exit codes above prove nothing on
 *     their own: vitest exits 0 on a file it skipped entirely, which is exactly what a
 *     suite that never saw its database looks like. Every file found on disk has to
 *     have run, as many times as a step here invokes it, with nothing failed and
 *     nothing skipped but the roundtrip's two phases seeing each other's tests.
 *
 * From the repository root, with a port nothing else is on:
 *
 *   PG_PORT=55613 pnpm live
 *
 * It starts a postgres container of its own, runs the live files, and removes the
 * container afterwards. `KEEP=1` leaves it up to look at.
 *
 * A container of its own rather than a server you already have, and that is the one
 * design decision worth stating: the roundtrip file needs two databases that have never
 * seen its account, and emptying a database that already exists means either a
 * `migrate reset` (which prisma 7 refuses to run unattended) or a client tool this
 * repository does not depend on. A fresh container is empty by construction, costs about
 * five seconds, and is what CI gets for free.
 *
 * Never the running instance: 5432, 5173, 3001 and `badlen-db-dev` are refused below
 * rather than trusted to the reader's attention, because the cost of that mistake is
 * somebody's real transactions.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const API = join(ROOT, 'apps/api');

/** The one file that cannot share a database, spelled the way ci.yml spells it. */
const TWO_PHASE = 'src/data-io/roundtrip.live.test.ts';

const KEEP = process.env.KEEP === '1';
const PG_PORT = process.env.PG_PORT ?? '';
const PG_NAME = process.env.PG_NAME ?? `badlen-db-live-${PG_PORT}`;

/**
 * Ports and container names that belong to the running instances, and never to this
 * script. No compose service pins a `container_name` any more, so a database
 * container answers to `<project>-db-1`: `badlen-dev` for the development stack and
 * `badlen` for the self-hosted one.
 */
const FORBIDDEN_PORTS = new Set(['5432', '5173', '3001']);
const FORBIDDEN_NAMES = new Set(['badlen-dev-db-1', 'badlen-db-1']);

function die(message) {
  console.error(`live-suites: ${message}`);
  process.exit(1);
}

/** Runs a command, streaming its output unless asked otherwise, and says whether it won. */
function run(command, args, { env = {}, quiet = false } = {}) {
  const res = spawnSync(command, args, {
    cwd: ROOT,
    stdio: quiet ? 'pipe' : 'inherit',
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  return res.status === 0;
}

/** Every `*.live.test.ts` under apps/api/src, relative to apps/api, sorted. */
function liveSuites() {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry.endsWith('.live.test.ts')) found.push(relative(API, path));
    }
  };
  walk(join(API, 'src'));
  return found.sort();
}

/** Waits for the container's postgres to answer, rather than sleeping a guess. */
function waitForPostgres(name) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (run('docker', ['exec', name, 'pg_isready', '-U', 'live'], { quiet: true })) return true;
    // Half a second, on the one call this file has to a clock. `Atomics.wait` blocks the
    // main thread in node, which is what a script driving synchronous steps wants.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  return false;
}

/**
 * What the `None of them was quietly skipped` step of the live job asserts, test by test.
 *
 * Green exit codes are not the property: with no LIVE_DB_URL every file above is still
 * loaded and still reported, and every one of its tests reads as skipped while the run
 * says nothing. So the reports are read instead of the statuses, and the four facts are
 * the job's own: every file found on disk was loaded as often as a step invokes it, no
 * file ran that is not one of them, nothing failed, and nothing was skipped except the
 * roundtrip's two phases seeing each other's tests.
 *
 * No count is asserted, for the reason the job spells out: a total goes red on the next
 * commit that adds a live test, and a guard that cries wolf gets deleted.
 */
function quietlySkipped(suites, reportDir) {
  const want = new Map(suites.map((file) => [file, file === TWO_PHASE ? 2 : 1]));
  const reports = ['shared', 'seed', 'restore'].map((name) =>
    JSON.parse(readFileSync(join(reportDir, `${name}.json`), 'utf8')),
  );
  const runs = reports
    .flatMap((report) => report.testResults)
    .map((file) => ({
      file: suites.find((suite) => file.name.endsWith(suite)) ?? file.name,
      tests: file.assertionResults,
    }));

  const wrong = [];
  for (const [file, times] of want) {
    const got = runs.filter((run) => run.file === file).length;
    if (got !== times) wrong.push(`${file} was loaded ${got} time(s), expected ${times}`);
  }
  for (const run of runs) {
    if (!want.has(run.file)) wrong.push(`${run.file} ran and is no live suite on disk`);
  }
  for (const run of runs) {
    for (const test of run.tests) {
      if (test.status === 'failed') wrong.push(`${run.file} failed: ${test.fullName}`);
    }
  }
  for (const run of runs.filter((run) => run.file !== TWO_PHASE)) {
    for (const test of run.tests) {
      if (test.status !== 'passed')
        wrong.push(`${run.file} did not run (${test.status}): ${test.fullName}`);
    }
  }
  const phases = runs.filter((run) => run.file === TWO_PHASE);
  for (const name of new Set(phases.flatMap((phase) => phase.tests.map((t) => t.fullName)))) {
    const ran = phases.some((phase) =>
      phase.tests.some((test) => test.fullName === name && test.status === 'passed'),
    );
    if (!ran) wrong.push(`${TWO_PHASE} ran ${name} in neither phase`);
  }

  const sum = (read) => reports.reduce((total, report) => total + read(report), 0);
  console.log({
    passed: sum((r) => r.numPassedTests),
    skipped: sum((r) => r.numPendingTests),
    failed: sum((r) => r.numFailedTests),
    fileRuns: runs.length,
  });
  return wrong;
}

function main() {
  if (!PG_PORT) die('set PG_PORT to a free port of your own, for instance PG_PORT=55613 pnpm live');
  if (FORBIDDEN_PORTS.has(PG_PORT)) die(`${PG_PORT} belongs to the running instance`);
  if (FORBIDDEN_NAMES.has(PG_NAME)) die(`${PG_NAME} is the running instance's database`);

  const suites = liveSuites();
  if (!suites.length) die('no live suite was found under apps/api/src');
  const shared = suites.filter((s) => s !== TWO_PHASE);
  if (shared.length === suites.length) die(`${TWO_PHASE} was not found: it has moved or gone`);

  console.log(`\n=== a postgres of this run's own, ${PG_NAME} on ${PG_PORT} ===`);
  const started = run('docker', [
    'run', '-d', '--name', PG_NAME,
    '-e', 'POSTGRES_USER=live', '-e', 'POSTGRES_PASSWORD=live', '-e', 'POSTGRES_DB=live',
    '-p', `${PG_PORT}:5432`, 'postgres:18-alpine',
  ]); // prettier-ignore
  if (!started) die(`the container did not start; ${PG_NAME} or ${PG_PORT} may already be taken`);
  if (!waitForPostgres(PG_NAME)) {
    run('docker', ['rm', '-fv', PG_NAME], { quiet: true });
    die('the container never became ready');
  }

  // The three databases ci.yml uses. `migrate deploy` creates the one it is pointed at.
  const url = (name) => `postgresql://live:live@127.0.0.1:${PG_PORT}/${name}?schema=public`;
  const SUITES_DB = url('live_suites');
  const SEED_DB = url('live_roundtrip_seed');
  const RESTORE_DB = url('live_roundtrip_restore');
  const dumpDir = join(tmpdir(), `badlen-roundtrip-${process.pid}`);
  const reportDir = join(tmpdir(), `badlen-live-reports-${process.pid}`);
  mkdirSync(reportDir, { recursive: true });

  const steps = [];
  const step = (title, fn) => {
    console.log(`\n=== ${title} ===`);
    const ok = fn();
    steps.push({ title, ok });
    return ok;
  };
  // The json report is what the guard below reads, test by test: `--reporter=default`
  // has to be named again for the run to stay readable while it is written.
  const vitest = (files, env, report) => () =>
    run('pnpm', ['--filter', '@badlen/api', 'exec', 'vitest', 'run', '--no-file-parallelism',
      '--reporter=default', '--reporter=json',
      `--outputFile.json=${join(reportDir, `${report}.json`)}`,
      ...files], { env }); // prettier-ignore

  // A migration that fails makes every suite after it meaningless, so it stops the run;
  // a suite that fails does not, since the point is to see everything that is red in one
  // go rather than one file per push.
  const prepare = (title, target) => {
    const ok = step(title, () =>
      run('pnpm', ['--filter', '@badlen/api', 'exec', 'prisma', 'migrate', 'deploy'], {
        env: { DATABASE_URL: target },
      }),
    );
    if (!ok) throw new Error(`${title}: the database is not usable`);
  };

  try {
    prepare('prepare the database the shared suites use', SUITES_DB);
    step(
      `the ${shared.length} suites that share a database`,
      vitest(shared, { LIVE_DB_URL: SUITES_DB }, 'shared'),
    );
    prepare('prepare the database the roundtrip is seeded into', SEED_DB);
    step(
      'the roundtrip, filling an account and taking both exports',
      vitest(
        [TWO_PHASE],
        { LIVE_DB_URL: SEED_DB, LIVE_PHASE: 'seed', LIVE_DUMP_DIR: dumpDir },
        'seed',
      ),
    );
    prepare('prepare the empty database the roundtrip restores into', RESTORE_DB);
    step(
      'the roundtrip, restoring both exports and comparing every column',
      vitest([TWO_PHASE], { LIVE_DB_URL: RESTORE_DB, LIVE_DUMP_DIR: dumpDir }, 'restore'),
    );
  } catch (error) {
    console.error(`\nlive-suites: ${error.message}`);
  } finally {
    // Only what this run made: the dump directory it named, and the container it started.
    rmSync(dumpDir, { recursive: true, force: true });
    if (KEEP) console.log(`\n${PG_NAME} left up. Remove it with: docker rm -fv ${PG_NAME}`);
    else run('docker', ['rm', '-fv', PG_NAME], { quiet: true });
  }

  console.log(`\n=== ${suites.length} live files, ${steps.length} steps ===`);
  for (const { title, ok } of steps) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${title}`);
  const failed = steps.filter((s) => !s.ok);
  if (failed.length || steps.length < 6) {
    rmSync(reportDir, { recursive: true, force: true });
    die(`${failed.length} step(s) failed`);
  }

  console.log('\n=== none of them was quietly skipped ===');
  const wrong = quietlySkipped(suites, reportDir);
  rmSync(reportDir, { recursive: true, force: true });
  if (wrong.length) {
    for (const line of wrong) console.error(`  ${line}`);
    die('the live suites did not run the way this script claims');
  }
  console.log('every live test ran against a real PostgreSQL');
}

main();
