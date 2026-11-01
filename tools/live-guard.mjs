/**
 * Whether the live suites really ran, read from their reports rather than from an exit
 * code: vitest exits 0 on a suite that skipped itself, and without `LIVE_DB_URL` every
 * one of these does. Used by the `Against a real database` workflow live.yml and by
 * `tools/live-suites.mjs`.
 *
 * No exact count, ever: a total goes red on the next live test added, and a guard that
 * cries wolf gets deleted. Being loaded (`fileRuns`) is not having run. What is asserted:
 *
 *   - the walk found something, including the two-phase file where TWO_PHASE says;
 *   - every file on disk was invoked as many times as a step invokes it;
 *   - nothing failed;
 *   - nothing was skipped, except the roundtrip's two phases seeing each other's tests:
 *     every test of that file passed in one phase or the other. Name a legitimately
 *     skipped test here rather than relaxing the rule.
 *
 * `liveSuites` walks the tree itself, independently of the `find` in live.yml, so a
 * discovery that silently matched nothing disagrees loudly.
 *
 *   node tools/live-guard.mjs <report.json> <report.json> <report.json>
 *
 * Reads TWO_PHASE from the environment; exits non-zero with a `::error::` annotation.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The one file that cannot share a database, since both its phases create one email. */
export const TWO_PHASE = 'src/data-io/roundtrip.live.test.ts';

/**
 * Every `*.live.test.ts` under a directory's `src`, named relative to it and sorted: found,
 * not written, since a written list once left a suite running nowhere.
 */
export function liveSuites(apiDir) {
  return readdirSync(join(apiDir, 'src'), { recursive: true })
    .map((path) => 'src/' + String(path).split(sep).join('/'))
    .filter((path) => path.endsWith('.live.test.ts'))
    .sort();
}

/** The four facts above, asked of the suites and the reports; the wrong ones, as sentences. */
export function auditLiveRun(suites, reports, twoPhase = TWO_PHASE) {
  const wrong = [];
  if (suites.length === 0) return ['no live suite was found under apps/api/src'];
  if (!suites.includes(twoPhase)) {
    return [
      `TWO_PHASE names ${twoPhase}, which no longer exists: ` +
        'the roundtrip steps run a path that moved',
    ];
  }

  const want = new Map(suites.map((file) => [file, file === twoPhase ? 2 : 1]));
  const runs = reports
    .flatMap((report) => report.testResults)
    .map((file) => ({
      file: suites.find((suite) => file.name.endsWith(suite)) ?? file.name,
      tests: file.assertionResults,
    }));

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
  for (const run of runs.filter((run) => run.file !== twoPhase)) {
    for (const test of run.tests) {
      if (test.status !== 'passed')
        wrong.push(`${run.file} did not run (${test.status}): ${test.fullName}`);
    }
  }
  const phases = runs.filter((run) => run.file === twoPhase);
  for (const name of new Set(phases.flatMap((phase) => phase.tests.map((t) => t.fullName)))) {
    const ran = phases.some((phase) =>
      phase.tests.some((test) => test.fullName === name && test.status === 'passed'),
    );
    if (!ran) wrong.push(`${twoPhase} ran ${name} in neither phase`);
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const reports = process.argv.slice(2).map((path) => JSON.parse(readFileSync(path, 'utf8')));
  const suites = liveSuites('apps/api');
  const wrong = auditLiveRun(suites, reports, process.env.TWO_PHASE ?? TWO_PHASE);
  if (wrong.length > 0) {
    for (const line of wrong) {
      console.log(`::error::the live suites did not run the way this job claims: ${line}`);
    }
    process.exit(1);
  }
  console.log('every live test ran against a real PostgreSQL');
}
