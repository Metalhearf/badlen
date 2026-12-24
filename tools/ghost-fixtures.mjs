/**
 * The sample answers the loading skeletons are rendered from, taken off an instance this
 * script raises itself.
 *
 * A Badlen skeleton is not drawn: it is the real page, mounted a second time with its
 * queries already answered and its ink taken away (`components/ghost/GhostPage.tsx`).
 * What has to be written down for that to work is therefore not a layout but a set of
 * API answers, one file per page under `apps/web/src/components/ghost/fixtures/`. This
 * writes them.
 *
 * ## Why a tool and not a hand-written file
 *
 * The shape of these answers is the shape of the API, and the API moves. Regenerating is
 * one command against a seeded demonstration account, which is also what makes the
 * figures plausible: an empty structure would not produce a skeleton at all, it would
 * produce the twenty-one `EmptyState` screens of the product, which is the one thing a
 * skeleton must never look like.
 *
 * ## Why it raises its own instance, on a clock that does not move
 *
 * These files are regenerated at every change to a value a reader can see, which is only
 * bearable if the diff holds that change and nothing else. Read off whatever instance
 * happened to be up, they hold far more: the demonstration account re-anchors itself to
 * today at each start (`demo/demo-seed.service.ts`), so a day of distance between two runs
 * moved 728 lines of prices and dates for no reason a reader could name, and the rule
 * "regenerate every time" would have been abandoned in three weeks.
 *
 * So the instance is this script's own, and its clock is `CLOCK` below rather than now:
 * a container of its own, a database that has never been seeded, and an API process that
 * loads `CLOCK_SHIM` before anything else. Every date, every price derived from one and
 * even `createdAt` then come out of the seeding identical from one run to the next. The
 * one thing left moving was the random half of the ULID primary keys, which `stableIds`
 * settles. Two runs, days apart, on two empty databases, produce the same six files.
 *
 * ## Why the answers are trimmed, and by how much
 *
 * These files ship inside the route chunk of the page they belong to, so their weight is
 * paid by every reader of that page. A list needs a page's worth of rows, not a year of
 * days: the raw `/dashboard` answer is 37,7 kB of which 29 kB is 129 points. `thin` samples
 * every long array down to 24 entries, at any depth, first and last kept, and a curve
 * keeps only its two ends (`curveEnds`), since a skeleton draws it as a block. The budget
 * is 5 to 8 kB gzip per page; the tool prints both sizes so a regeneration that blows it
 * is visible.
 *
 * ## Running it
 *
 *   pnpm ghost-fixtures
 *
 * It needs docker and about twenty seconds. `PG_PORT` and `API_PORT` pin the two ports
 * it would otherwise pick free ones for, and `KEEP=1` leaves the container up to look at.
 */
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { format, resolveConfig } from 'prettier';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const API_DIR = join(ROOT, 'apps', 'api');
const OUT = join(ROOT, 'apps', 'web', 'src', 'components', 'ghost', 'fixtures');

/**
 * The day these files are written on, and the only reason they can be written twice.
 *
 * Moving it rewrites all six, since the whole portfolio is modelled from it: sixteen
 * years of history end here, the loans are this old, and `window=1y` cuts here. That is
 * a deliberate act and not a side effect of running this script, which is exactly the
 * property wanted, a regeneration a month from now still produces this same day.
 *
 * Midday UTC rather than midnight, so the day is the same day in every timezone a reader
 * of this repository sits in.
 */
const CLOCK = '2026-09-15T12:00:00.000Z';

/**
 * What the API process loads before anything else.
 *
 * `Date` is replaced by a subclass reading `CLOCK`, which is enough for the whole
 * process: the demo model takes its anchor from `new Date()`, prisma fills every
 * `@default(now())` from it, and the routes cut their windows with it. Frozen rather
 * than merely shifted, because `createdAt` is written to the millisecond and a shift
 * would leave the three goals holding the instant the seeding ran.
 */
const CLOCK_SHIM = `
const at = Date.parse(process.env.BADLEN_CLOCK);
const Real = Date;
class Frozen extends Real {
  constructor(...args) {
    super(...(args.length ? args : [at]));
  }
  static now() {
    return at;
  }
}
globalThis.Date = Frozen;
`;

/** How many entries any one array keeps. Enough for a shape, not a year of days. */
const KEEP = 24;

/**
 * Ports and container names that belong to the running instances, and never to this
 * script. No compose service pins a `container_name` any more, so a database
 * container answers to `<project>-db-1`: `badlen-dev` for the development stack and
 * `badlen` for the self-hosted one.
 */
const FORBIDDEN_PORTS = new Set(['5432', '5173', '3001']);
const FORBIDDEN_NAMES = new Set(['badlen-dev-db-1', 'badlen-db-1']);

const KEEP_CONTAINER = process.env.KEEP === '1';

/**
 * The same answer with every long array evenly sampled down to `KEEP`, at any depth.
 *
 * Sampled rather than sliced from one end, and applied by depth rather than by a list of
 * field names: a skeleton curve that stops in March has a different silhouette from the
 * one the reader is waiting for, and a rule written per field goes stale the day the API
 * nests a new series one level deeper. `/analytics` alone hides three of them, one inside
 * `drawdown`.
 */
function thin(value) {
  if (Array.isArray(value)) {
    const kept =
      value.length <= KEEP
        ? value
        : Array.from(
            { length: KEEP },
            (_, i) => value[Math.round((i * (value.length - 1)) / (KEEP - 1))],
          );
    return kept.map(thin);
  }
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, thin(v)]));
  return value;
}

/**
 * A curve's points cut to its first and last, under the named keys. A skeleton draws every
 * chart as a block (`ChartFrame`), so the points between were weight no reader saw; the two
 * ends keep what the page reads off a curve besides drawing it, its start and its latest.
 */
const curveEnds =
  (...keys) =>
  (answer) =>
    Object.fromEntries(
      Object.entries(answer).map(([k, v]) => [
        k,
        keys.includes(k) && v.length > 2 ? [v[0], v[v.length - 1]] : v,
      ]),
    );

/** A ULID, which is what every primary key a fresh instance writes is. */
const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/**
 * The same answer with every identifier replaced by a counter, in the order it is met.
 *
 * With the clock frozen this is the last thing that differs between two runs: a ULID is
 * a timestamp and a random tail, and only the tail moves. A skeleton never
 * draws an identifier: it is a react key and a foreign key, never ink, so naming
 * them costs the file nothing and saves about four kilobytes. The same string always
 * gets the same name, so a row still points at the account it came from.
 */
function stableIds(value, names) {
  if (Array.isArray(value)) return value.map((v) => stableIds(v, names));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stableIds(v, names)]));
  if (typeof value !== 'string' || !ULID.test(value)) return value;
  if (!names.has(value)) names.set(value, `id-${names.size + 1}`);
  return names.get(value);
}

/**
 * One file per page: what to fetch and under which fixture key.
 *
 * The key is what `GhostPage` looks a react-query key up under: the first one or two
 * segments joined by a slash, so `['dashboard', '1y', 'all']` finds `dashboard` and
 * `['analytics', 'evolution', 'fr']` finds `analytics/evolution`. Everything after that
 * (a window, a category, a language) is deliberately not part of the match: the text is
 * transparent, so a French fixture serves an English reader and a 1y curve serves a 3m
 * one without anybody being able to tell.
 */
const PAGES = {
  dashboard: [
    ['dashboard', '/dashboard?window=1y&category=all', curveEnds('series')],
    ['categories/summary', '/categories/summary?window=1y'],
    ['insights', '/insights?lang=fr'],
    ['profile', '/profile'],
    ['goals', '/goals'],
    ['accounts', '/accounts'],
    ['achievements', '/achievements'],
  ],
  // Every held line at once, at /lignes. Two answers, because the overview asks the
  // accounts route which of them are closed: a line of an archived account is drawn faded
  // and its panel offers no correction.
  lines: [
    ['positions', '/positions'],
    ['accounts', '/accounts'],
  ],
  performance: [['analytics/performance', '/analytics/performance?lang=fr']],
  // The wealth screen, its categories and its accounts: the accounts and the
  // curve at its head, then what a category's and an account's first tab ask for once
  // they are up. One category and one account stand for all of them, the securities
  // ones, which draw the most, because a block's skeleton is that block at its size and
  // not the reader's own figures. The account is found in the accounts answer, which is
  // why a path can be a function of what this page has already been answered.
  wealth: [
    ['accounts', '/accounts'],
    ['dashboard', '/dashboard?window=1y&category=all', curveEnds('series')],
    ['accountVariations', '/accounts/variations?window=ytd'],
    ['scopeAnalysis', '/analysis/category/investissement'],
    [
      'accountPerformance',
      (got) => `/accounts/${got.accounts.find((a) => a.type === 'pea').id}/performance?window=1y`,
      curveEnds('series'),
    ],
  ],
  // Two answers, because the page reads two routes: the curve and the drift come from
  // /analytics, and the three summary tiles above them are the wealth screen's own
  // figures over the whole history (see `SummaryRow` in `pages/Evolution.tsx`).
  evolution: [
    ['analytics/evolution', '/analytics?lang=fr', curveEnds('series', 'drift')],
    ['dashboard', '/dashboard?window=all&category=all', curveEnds('series')],
  ],
  transactions: [
    // `total` has to agree with the rows kept, or the list asks for a next page that
    // never comes and the skeleton grows a "load more" button the real page will not have.
    ['transactions', '/transactions?limit=24', (p) => ({ ...p, total: p.rows.length })],
    ['categories', '/categories'],
    ['accounts', '/accounts'],
  ],
};

function die(message) {
  console.error(`ghost-fixtures: ${message}`);
  process.exit(1);
}

/** Runs a command, streaming its output unless asked otherwise, and says whether it won. */
function run(command, args, { cwd = ROOT, env = {}, quiet = false } = {}) {
  const res = spawnSync(command, args, {
    cwd,
    stdio: quiet ? 'pipe' : 'inherit',
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
  return res.status === 0;
}

/** A port nothing is listening on, asked of the kernel rather than guessed. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(String(port)));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for the container's postgres to answer, rather than sleeping a guess. */
async function waitForPostgres(name) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (run('docker', ['exec', name, 'pg_isready', '-U', 'ghost'], { quiet: true })) return true;
    await sleep(500);
  }
  return false;
}

/** Waits for the API to serve, and gives up if the process died on the way. */
async function waitForApi(api, child) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) return false;
    try {
      if ((await fetch(`${api}/api/health`)).ok) return true;
    } catch {
      // Not listening yet.
    }
    await sleep(500);
  }
  return false;
}

/** The demonstration account's cookies, as one `Cookie` header. */
async function signIn(api) {
  const res = await fetch(`${api}/api/auth/demo`, { method: 'POST' });
  if (!res.ok) throw new Error(`POST /auth/demo answered ${res.status}`);
  const jar = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  if (!jar) throw new Error('the demo sign-in set no cookie');
  return jar;
}

async function get(api, path, cookie) {
  const res = await fetch(`${api}/api${path}`, { headers: { cookie } });
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return res.json();
}

/** Signs in, fetches every page's answers, and writes the six files. */
async function harvest(api) {
  const cookie = await signIn(api);
  mkdirSync(OUT, { recursive: true });
  for (const [page, entries] of Object.entries(PAGES)) {
    const fixture = {};
    const got = {};
    for (const [key, path, after] of entries) {
      got[key] = await get(api, typeof path === 'function' ? path(got) : path, cookie);
      const trimmed = thin(got[key]);
      fixture[key] = after ? after(trimmed) : trimmed;
    }
    // Through prettier and under the repo's own config, because `pnpm format:check` reads
    // these files like any other and a generator whose output the gate rejects is a
    // generator nobody runs twice.
    const file = join(OUT, `${page}.json`);
    const json = await format(JSON.stringify(stableIds(fixture, new Map())), {
      ...(await resolveConfig(file)),
      parser: 'json',
    });
    writeFileSync(file, json);
    const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
    console.log(
      `${page.padEnd(13)} ${kb(json.length).padStart(9)} raw  ${kb(gzipSync(json).length).padStart(9)} gzip`,
    );
  }
}

async function main() {
  const pgPort = process.env.PG_PORT ?? (await freePort());
  const apiPort = process.env.API_PORT ?? (await freePort());
  const pgName = `badlen-db-ghost-${pgPort}`;
  for (const port of [pgPort, apiPort])
    if (FORBIDDEN_PORTS.has(port)) die(`${port} belongs to the running instance`);
  if (FORBIDDEN_NAMES.has(pgName)) die(`${pgName} is the running instance's database`);

  // The compiled API rather than the one a `dist/` from last week holds: these answers are
  // the answers of the code in the tree, or the fixtures record a product that is gone.
  console.log('\n=== compiling shared and the API ===');
  if (!run('pnpm', ['--filter', '@badlen/shared', 'build'])) die('@badlen/shared did not build');
  if (!run('pnpm', ['--filter', '@badlen/api', 'build'])) die('@badlen/api did not build');

  console.log(`\n=== a postgres of this run's own, ${pgName} on ${pgPort} ===`);
  const started = run('docker', [
    'run', '-d', '--name', pgName,
    '-e', 'POSTGRES_USER=ghost', '-e', 'POSTGRES_PASSWORD=ghost', '-e', 'POSTGRES_DB=ghost',
    '-p', `127.0.0.1:${pgPort}:5432`, 'postgres:18-alpine',
  ], { quiet: true }); // prettier-ignore
  if (!started) die(`the container did not start; ${pgName} or ${pgPort} may already be taken`);

  const url = `postgresql://ghost:ghost@127.0.0.1:${pgPort}/ghost?schema=public`;
  const shimDir = mkdtempSync(join(tmpdir(), 'badlen-ghost-'));
  const shim = join(shimDir, 'frozen-clock.mjs');
  writeFileSync(shim, CLOCK_SHIM);
  let api = null;

  try {
    if (!(await waitForPostgres(pgName))) throw new Error('the container never became ready');
    console.log('\n=== the schema, on a database that has never been seeded ===');
    const migrated = run('pnpm', ['--filter', '@badlen/api', 'exec', 'prisma7', 'migrate', 'deploy'], { env: { DATABASE_URL: url } }); // prettier-ignore
    if (!migrated) throw new Error('prisma7 migrate deploy failed');

    console.log(`\n=== the API, seeding the demonstration account on ${CLOCK} ===`);
    // Its own `.env` is still read, so the secrets below are what a checkout without one
    // needs; anything named here wins over the file, which is what keeps the run off
    // whatever database that file points at.
    api = spawn('node', ['--import', shim, 'dist/main.js'], {
      cwd: API_DIR,
      stdio: 'pipe',
      env: {
        ...process.env,
        BADLEN_CLOCK: CLOCK,
        NODE_ENV: 'development',
        DATABASE_URL: url,
        PORT: apiPort,
        DEMO_SEED_ENABLED: 'true',
        JWT_ACCESS_SECRET: 'ghost-fixtures-access-secret-not-a-real-one',
        SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      },
    });
    const log = [];
    for (const stream of [api.stdout, api.stderr]) stream.on('data', (c) => log.push(String(c)));
    const address = `http://127.0.0.1:${apiPort}`;
    if (!(await waitForApi(address, api))) {
      console.error(log.join(''));
      throw new Error('the API never answered');
    }

    console.log('\n=== the answers ===');
    await harvest(address);
  } catch (error) {
    console.error(`\nghost-fixtures: ${error.message}`);
    process.exitCode = 1;
  } finally {
    // Only what this run made: the process it spawned, the shim it wrote, the container
    // it named.
    if (api) api.kill();
    rmSync(shimDir, { recursive: true, force: true });
    if (KEEP_CONTAINER) console.log(`\n${pgName} left up. Remove it with: docker rm -fv ${pgName}`);
    else run('docker', ['rm', '-fv', pgName], { quiet: true });
  }
}

await main();
