#!/usr/bin/env node
/**
 * Which French pages of the documentation site have fallen behind their English
 * originals.
 *
 * English is the master: a page is written or corrected in English first, and its
 * French counterpart is caught up afterwards. Nothing in the toolchain notices the
 * gap, because a stale translation is a valid page -- it builds, it links, it reads
 * well. It is only wrong about the product.
 *
 * So this is a report and not a test, deliberately. A test would go red on the commit
 * that improves an English page, which is the commit that has done nothing wrong, and
 * it would stay red until somebody translates. A gate that fires on the correct act is
 * a gate people learn to skip. This prints instead, and says nothing when every page
 * is caught up.
 *
 * What it compares is the date of the last commit that touched each file, read from
 * git in one pass. That is a proxy and it knows it: a commit that reformats an English
 * page without changing a sentence marks its translation late, and a commit that
 * touches both at once marks nothing. Both errors are cheap -- the first asks for a
 * reading that finds nothing to do, the second is the shape of a correct change. What
 * it cannot miss is the expensive case: an English page edited weeks ago whose French
 * side nobody came back to.
 *
 * The other direction has a heading of its own: a French page touched after its English
 * twin, which is how a correction made on one side only leaves the other saying something
 * false. A translation caught up late looks exactly the same from here, so each pair is
 * printed with the subject of its last French commit -- that is what tells the two apart.
 *
 * `--check` exits 1 when anything is late, for whoever wants to wire it into a job of
 * their own. Not on that last heading, for the reason above: catching a translation up is
 * the correct act. Without it the exit code is 0 whatever the report says.
 */
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = 'docs/src/content/docs';
const FR = `${CONTENT}/fr/`;

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' });

/** The English page a French one derives from: the same path, without the `fr/` level. */
const englishOf = (frPath) => CONTENT + '/' + frPath.slice(FR.length);
const frenchOf = (enPath) => FR + enPath.slice(CONTENT.length + 1);

/**
 * The last commit date of every tracked file under the content directory, in one spawn.
 * `--name-only` repeats a path once per commit that touched it and the log is newest
 * first, so the first time a path appears carries its latest date.
 */
function lastTouched() {
  const log = git('log', '--format=%ct', '--name-only', '--', CONTENT);
  const dates = new Map();
  let at = 0;
  for (const line of log.split('\n')) {
    if (/^\d+$/.test(line)) at = Number(line);
    else if (line && !dates.has(line)) dates.set(line, at);
  }
  return dates;
}

const day = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

const tracked = git('ls-files', '--', CONTENT).split('\n').filter(Boolean);
const pages = tracked.filter((p) => /\.mdx?$/.test(p));
const dates = lastTouched();

const english = pages.filter((p) => !p.startsWith(FR));
const french = new Set(pages.filter((p) => p.startsWith(FR)));

const missing = [];
const stale = [];
const ahead = [];
let fresh = 0;
for (const en of english) {
  const fr = frenchOf(en);
  if (!french.has(fr)) missing.push(en);
  else if ((dates.get(fr) ?? 0) < (dates.get(en) ?? 0)) stale.push({ en, fr });
  else if ((dates.get(fr) ?? 0) > (dates.get(en) ?? 0)) ahead.push({ en, fr });
  else fresh += 1;
}
/** A French page whose English original was renamed or deleted: served, and about nothing. */
const orphans = [...french].filter((fr) => !english.includes(englishOf(fr)));

const name = (p) => p.slice(CONTENT.length + 1);
const subject = (p) => git('log', '-1', '--format=%s', '--', p).trim();
if (stale.length) {
  console.log(`\n${stale.length} page(s) en retard sur l'anglais :`);
  for (const { en, fr } of stale.sort((a, b) => dates.get(a.en) - dates.get(b.en))) {
    console.log(
      `  ${name(en).padEnd(44)} anglais ${day(dates.get(en))}  français ${day(dates.get(fr))}`,
    );
  }
}
if (ahead.length) {
  console.log(`\n${ahead.length} page(s) française(s) corrigée(s) après leur anglaise :`);
  for (const { fr } of ahead.sort((a, b) => dates.get(b.fr) - dates.get(a.fr))) {
    console.log(`  ${name(fr).padEnd(44)} français ${day(dates.get(fr))}  ${subject(fr)}`);
  }
}
if (missing.length) {
  console.log(`\n${missing.length} page(s) pas encore traduite(s) :`);
  for (const en of missing) console.log(`  ${name(en)}`);
}
if (orphans.length) {
  console.log(`\n${orphans.length} page(s) française(s) sans original anglais :`);
  for (const fr of orphans) console.log(`  ${name(fr)}`);
}

console.log(
  `\n${english.length} pages anglaises · ${fresh} à jour · ${stale.length} en retard · ` +
    `${missing.length} à traduire · ${ahead.length} française(s) en avance · ${orphans.length} orpheline(s)`,
);

if (process.argv.includes('--check') && stale.length + missing.length + orphans.length > 0) {
  process.exitCode = 1;
}
