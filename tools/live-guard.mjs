/**
 * Whether the live suites really ran, read from their reports rather than from an exit
 * code. Both things that orchestrate them end here: the `Against a real database` job of
 * ci.yml, and `tools/live-suites.mjs`, which is that job on a PostgreSQL of your own.
 *
 * Green exit codes are not the property. vitest exits 0 on a suite it skipped entirely,
 * and without `LIVE_DB_URL` every one of these files skips itself, so a run against no
 * database at all is green from end to end. One of them was red for 81 commits and no run
 * ever mentioned it.
 *
 * What is asserted is that no test was left unrun, test by test. It used to be a total:
 * `{ passed: 54, skipped: 3, failed: 0, fileRuns: 7 }`, exact. That went red on the next
 * commit that added a live test, which is a false alarm on a guard whose whole value is
 * being believed when it speaks -- and the cure for a guard that cries wolf is always to
 * delete the guard, which would reopen the hole. A total is not the property anyway: 54
 * was a consequence of how many tests happened to be written, and it moves for reasons
 * that have nothing to do with whether they ran. So: do not put a count back. Adding a
 * live test must leave this silent. If you want the numbers, they are printed below,
 * unasserted.
 *
 * `fileRuns` in particular proves nothing on its own, which was checked rather than
 * assumed: with no LIVE_DB_URL the files are still loaded and still reported, so all the
 * runs are there and every one of them is green and empty. Being loaded and having run
 * are different facts.
 *
 * The four that carry the meaning:
 *
 *   - the walk found something, and found the two-phase file where TWO_PHASE says it is,
 *     since the steps running that one still name it by hand;
 *   - every file on disk was invoked, as many times as a step invokes it, so a file that
 *     runs nowhere is caught by name and not as a lowered number that reads like a
 *     deleted test;
 *   - nothing failed;
 *   - nothing was skipped except the roundtrip's two phases seeing each other's tests.
 *     That last one is the whole point: "skipped" is what a missing LIVE_DB_URL looks
 *     like, so the single-phase files must skip nothing at all, and every test of the
 *     two-phase file must have passed in one phase or the other. Should one of them ever
 *     gain a test that is legitimately skipped, name that test here rather than relaxing
 *     the rule.
 *
 * `liveSuites` walks the tree itself rather than being handed the list that was run, and
 * in ci.yml the independence is the point: the step choosing what to run finds its files
 * with `find`, this one finds them again with node, and two walks of the same tree
 * disagree loudly when either breaks. A discovery that silently matched nothing takes its
 * own invocation down with it; a guard sharing that list would agree that nothing was
 * left unrun.
 *
 * As a command, for ci.yml, from the repository root:
 *
 *   node tools/live-guard.mjs <report.json> <report.json> <report.json>
 *
 * It reads TWO_PHASE from the environment and exits non-zero on the first thing wrong,
 * naming it with a `::error::` annotation.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The one file that cannot share a database, since both its phases create one email. */
export const TWO_PHASE = 'src/data-io/roundtrip.live.test.ts';

/**
 * Every `*.live.test.ts` under a directory's `src`, named relative to it and sorted.
 *
 * The list is found rather than written. What a written one cost is on the record:
 * src/transactions/search-fold.live.test.ts landed in 804df14 and was never added to it,
 * so it ran in no job at all, and since a `.live` file skips itself without LIVE_DB_URL
 * it had never executed anywhere.
 */
export function liveSuites(apiDir) {
  return readdirSync(join(apiDir, 'src'), { recursive: true })
    .map((path) => 'src/' + String(path).split(sep).join('/'))
    .filter((path) => path.endsWith('.live.test.ts'))
    .sort();
}

/**
 * The four facts above, asked of the suites on disk and the reports of what ran.
 *
 * Returns the sentences that are wrong, empty when nothing is.
 */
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
