// Does anything still stop this repository from compiling with TypeScript 7 alone?
//
// Two TypeScript packages are installed side by side, and the reason is in the root
// package.json: `@typescript/native` is the 7, which compiles everything, and
// `typescript` is an alias of `@typescript/typescript6`, which compiles nothing and
// exists only because two tools refuse to load next to a 7.
//
// That is tracked debt with no natural end, and the trap is that its release date is
// not ours to pick. It is the day those two tools accept a 7, and neither will
// announce it here: a package installed under an alias does not appear in
// `pnpm outdated`, so the range could open months before anyone noticed. This script
// is that notice, and its whole job is to stay quiet until then.
//
// The two blockers, both read from the registry rather than from the lockfile, because
// the question is what the *latest published* version accepts and not what we happen
// to have installed:
//
//   - typescript-eslint, whose parser declares a `typescript` peer range. 8.69.0 says
//     `>=4.8.4 <6.1.0`. This is the one that was mistaken for a TypeScript 7.1 wait.
//   - @nestjs/cli, which `apps/api` runs as `nest build`. 12.0.0 depends on
//     `typescript ~6.0.2`, a hard dependency and not a peer, so it brings its own 6
//     along; the alias is what keeps that from being a second, conflicting copy.
//
// Both have to open before the alias can go, so this script speaks only when every
// blocker it knows about accepts a 7 — announcing one of the two would announce a
// release that is not one.
//
// Run it by hand with `pnpm ts7:check`; .github/workflows/ts7-watch.yml runs it weekly,
// which is the cadence the answer actually changes at. It is deliberately not in the
// local quality gate: that gate is offline and fast on purpose, and a network call on
// every pass is exactly the kind of cost that was cut out of it.

/** The packages that pin a TypeScript 6, and the field each declares it in. */
const BLOCKERS = [
  {
    name: 'typescript-eslint',
    field: 'peerDependencies',
    why: 'the parser eslint.config.mjs loads',
  },
  {
    name: '@nestjs/cli',
    field: 'dependencies',
    why: "the compiler behind apps/api's `nest build`",
  },
];

/**
 * Whether one semver comparator rules out every 7.x: true, false, or null when this
 * cannot read the comparator at all.
 *
 * A hand-written reader rather than `semver`, which is not a dependency of this
 * repository and is not worth becoming one for thirty lines. It covers every form npm
 * ranges actually use, and answers null for anything else, so an unfamiliar range
 * reads as "I cannot tell" instead of as an opening.
 *
 * The question is the whole 7 line and not one probe version, because `~7.0.2` and
 * `^7.3.0` both accept a 7 while accepting no single version one could sensibly probe
 * with. So: does this comparator leave any 7.x reachable?
 */
function excludesSeven(comparator) {
  if (comparator === '*' || comparator === '') return false;

  // The prerelease and build suffixes are matched so a range carrying one is read
  // rather than refused, and dropped, because no bound this asks about turns on them.
  const grammar = /^(>=|<=|>|<|\^|~|=)?v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+][0-9A-Za-z.-]+)?$/;
  const parsed = grammar.exec(comparator);
  if (!parsed) return null;

  const [, op = '=', rawMajor, rawMinor, rawPatch] = parsed;
  const major = Number(rawMajor);
  const minor = Number(rawMinor ?? 0);
  const patch = Number(rawPatch ?? 0);
  // Whether the bound sits at or below the very first 7, which is what decides the
  // two open-ended operators when they land on major 7 itself.
  const atFloorOfSeven = major === 7 && minor === 0 && patch === 0;

  switch (op) {
    // `<7.0.0` and anything below it leaves no 7; `<7.1.0` leaves 7.0.x.
    case '<':
      return major < 7 || atFloorOfSeven;
    case '<=':
      return major < 7;
    case '>':
      // `>7.0.0` still leaves 7.0.1; only a floor in the 8 line or above closes the 7.
      return major > 7;
    case '>=':
      return major > 7;
    // A caret, a tilde and a bare version are all confined to their own major.
    case '^':
    case '~':
    case '=':
      return major !== 7;
    default:
      return null;
  }
}

/**
 * Whether a full range admits some 7.x: true, false, or null for a range this cannot read.
 *
 * `||` separates alternatives, whitespace separates conjunctions. A range like
 * `>=4.8.4 <6.1.0` is one alternative of two comparators, and any single comparator
 * this reader does not recognise makes the whole answer null.
 */
function rangeAdmitsSeven(range) {
  let unreadable = false;

  const open = range.split('||').some((alternative) => {
    const comparators = alternative.trim().split(/\s+/).filter(Boolean);
    const verdicts = comparators.map(excludesSeven);
    if (verdicts.includes(null)) {
      unreadable = true;
      return false;
    }
    return verdicts.every((excluded) => excluded === false);
  });

  if (open) return true;
  return unreadable ? null : false;
}

async function latestManifest(name) {
  const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`registry answered ${response.status}`);
  return response.json();
}

const findings = [];

for (const blocker of BLOCKERS) {
  let manifest;
  try {
    manifest = await latestManifest(blocker.name);
  } catch (error) {
    // A registry that cannot be reached is not an answer, and treating it as one in
    // either direction would be worse than saying so: a red gate over someone's flaky
    // network is a regression, and a silent pass would let the watch rot unnoticed.
    // One line, and exit 0.
    console.error(`ts7: cannot read ${blocker.name} from the registry (${error.message}); unknown`);
    process.exit(0);
  }

  const range = manifest[blocker.field]?.typescript;
  if (typeof range !== 'string') {
    console.error(
      `ts7: ${blocker.name}@${manifest.version} declares no typescript in ${blocker.field}; ` +
        'unknown, check by hand',
    );
    process.exit(0);
  }

  const verdict = rangeAdmitsSeven(range);
  if (verdict === null) {
    console.error(
      `ts7: cannot read the range "${range}" of ${blocker.name}@${manifest.version}; ` +
        'unknown, check by hand',
    );
    process.exit(0);
  }

  // Nothing to say about a blocker that is still a blocker. That silence is the
  // point: a watch that prints on every run is one that gets filtered out.
  if (verdict === false) process.exit(0);

  findings.push(`${blocker.name}@${manifest.version}, ${blocker.why}, accepts ${range}`);
}

console.log('Every TypeScript 6 blocker has opened up:');
for (const finding of findings) console.log(`  - ${finding}`);
console.log('');
console.log('The alias can go. In the four package.json files that carry it:');
console.log('  - drop the "typescript": "npm:@typescript/typescript6@^6.0.2" line;');
console.log('  - rename "@typescript/native": "npm:typescript@^7.x" back to "typescript";');
console.log('  - point the `node node_modules/@typescript/native/bin/tsc` scripts at');
console.log('    node_modules/typescript/bin/tsc, and drop the local note that');
console.log('    forbids shortening them;');
console.log('  - drop "@typescript/native" from knip.jsonc ignoreDependencies;');
console.log('  - delete this script, its pnpm ts7:check entry and its workflow.');
process.exit(1);
