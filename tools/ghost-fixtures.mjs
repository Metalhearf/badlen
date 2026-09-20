/**
 * The sample answers the loading skeletons are rendered from, taken off a live instance.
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
 * ## Why the answers are trimmed, and by how much
 *
 * These files ship inside the route chunk of the page they belong to, so their weight is
 * paid by every reader of that page. A curve needs a shape, not a year of days: the raw
 * `/dashboard` answer is 37,7 kB of which 29 kB is 129 points. `thin` samples every long
 * array down to 24 entries, at any depth, first and last kept, and the curve is the same
 * curve at skeleton opacity. The budget is 5 to 8 kB gzip per page; the tool prints both
 * sizes so a regeneration that blows it is visible.
 *
 * ## Running it
 *
 *   API=http://localhost:3121 node tools/ghost-fixtures.mjs
 *
 * against an instance whose `DEMO_SEED_ENABLED` is on. It signs in as the demonstration
 * account, which is read-only, so this reads and writes nothing on the server.
 */
import { gzipSync } from 'node:zlib';
import { format, resolveConfig } from 'prettier';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const API = (process.env.API ?? 'http://localhost:3121').replace(/\/$/, '');
const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'apps',
  'web',
  'src',
  'components',
  'ghost',
  'fixtures',
);

/** How many entries any one array keeps. Enough for a shape, not a year of days. */
const KEEP = 24;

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
    ['dashboard', '/dashboard?window=1y&category=all'],
    ['categories/summary', '/categories/summary?window=1y'],
    ['insights', '/insights?lang=fr'],
    ['profile', '/profile'],
    ['goals', '/goals'],
    ['accounts', '/accounts'],
    ['achievements', '/achievements'],
  ],
  // Every held line at once, under /patrimoine. Two answers, because the overview asks the
  // accounts route which of them are closed: a line of an archived account is drawn faded
  // and its panel offers no correction.
  lines: [
    ['positions', '/positions'],
    ['accounts', '/accounts'],
  ],
  performance: [['analytics/performance', '/analytics/performance?lang=fr']],
  // Two answers, because the page reads two routes: the curve and the drift come from
  // /analytics, and the three summary tiles above them are the wealth screen's own
  // figures over the whole history (see `SummaryRow` in `pages/Evolution.tsx`).
  evolution: [
    ['analytics/evolution', '/analytics?lang=fr'],
    ['dashboard', '/dashboard?window=all&category=all'],
  ],
  transactions: [
    // `total` has to agree with the rows kept, or the list asks for a next page that
    // never comes and the skeleton grows a "load more" button the real page will not have.
    ['transactions', '/transactions?limit=24', (p) => ({ ...p, total: p.rows.length })],
    ['categories', '/categories'],
    ['accounts', '/accounts'],
  ],
};

/** The demonstration account's cookies, as one `Cookie` header. */
async function signIn() {
  const res = await fetch(`${API}/api/auth/demo`, { method: 'POST' });
  if (!res.ok) throw new Error(`POST /auth/demo answered ${res.status}. Is DEMO_SEED_ENABLED on?`);
  const jar = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  if (!jar) throw new Error('the demo sign-in set no cookie');
  return jar;
}

async function get(path, cookie) {
  const res = await fetch(`${API}/api${path}`, { headers: { cookie } });
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return res.json();
}

const cookie = await signIn();
mkdirSync(OUT, { recursive: true });

for (const [page, entries] of Object.entries(PAGES)) {
  const fixture = {};
  for (const [key, path, after] of entries) {
    const trimmed = thin(await get(path, cookie));
    fixture[key] = after ? after(trimmed) : trimmed;
  }
  // Through prettier and under the repo's own config, because `pnpm format:check` reads
  // these files like any other and a generator whose output the gate rejects is a
  // generator nobody runs twice.
  const file = join(OUT, `${page}.json`);
  const json = await format(JSON.stringify(fixture), {
    ...(await resolveConfig(file)),
    parser: 'json',
  });
  writeFileSync(file, json);
  const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
  console.log(
    `${page.padEnd(13)} ${kb(json.length).padStart(9)} raw  ${kb(gzipSync(json).length).padStart(9)} gzip`,
  );
}
