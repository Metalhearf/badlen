/**
 * The reader's own backup, taken and given back, and counted on both sides.
 *
 * `GET /api/data/export` and `POST /api/data/import` are the only two doors a reader
 * can reach from their browser, and the README's promise that their data stays theirs
 * rests on the pair of them. This walks that path over HTTP, the way the settings page
 * does, and then compares the two sides in the database, column by column.
 *
 * It is not the live roundtrip suite next door. That one calls `DataIoService` in
 * process and compares a hand-written list of columns, which is why `iban`, `bic`,
 * `contributionsEur`, `contributionsStatedAt` and `changeKind` could all be lost
 * without it going red: a column nobody wrote into the list is a column nobody
 * compares. Here the list comes out of `schema.prisma` itself, and a column that is on
 * neither list below stops the run before it measures anything. A census that silently
 * skips a column is worse than no census, because it reads as a clean bill.
 *
 * The restore merges into whoever is signed in, so the target is a reader registered
 * for the occasion rather than a wiped database: an empty account is an empty account
 * whichever way it got that way, and this never has to destroy anything to be sure.
 *
 * Usage, with an API and a database of your own (never his, never 5432, never 3001):
 *
 *   node tools/roundtrip.mjs \
 *     --db 'postgresql://ar:ar@127.0.0.1:55440/ar?schema=public' \
 *     --api http://127.0.0.1:3055/api \
 *     --user demo@badlen.fr --password '...' [--scope full] [--passphrase '...']
 *     [--totp BASE32SECRET] [--twice]
 *
 * It writes the two censuses and the file it took to --out (default /tmp/badlen-roundtrip-bench)
 * and prints the table of gaps. Exit code 0 means every gap was zero.
 */

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_DIR = join(HERE, '..', 'apps', 'api');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const DB_URL = arg('db', process.env.DATABASE_URL);
const API = arg('api', 'http://127.0.0.1:3055/api').replace(/\/$/, '');
const USER = arg('user');
const PASSWORD = arg('password');
const SCOPE = arg('scope', 'full');
const PASSPHRASE = arg('passphrase');
// The second factor of the reader being measured, as the base32 string their
// authenticator holds. Needed because a reader who turned two-factor authentication on
// cannot be signed in without a code, and because what becomes of that second factor
// across a restore is one of the questions this bench exists to answer.
const TOTP = arg('totp');
const OUT = arg('out', '/tmp/badlen-roundtrip-bench');
const LABEL = arg('label', USER ?? 'run');
// The same file restored a second time into the same reader. A restore merges rather
// than replaces, so "what happens on the second one" is a question the reader will ask
// the day they click twice, and the only honest way to answer it is to click twice.
const TWICE = process.argv.includes('--twice');

/* ------------------------------------------------------------------ the census */

/**
 * Columns this bench does not compare, and why each one is not a hole.
 *
 * Everything else in `schema.prisma` is compared. The two lists are checked against the
 * schema before anything is measured, so a column added tomorrow makes this stop rather
 * than quietly fall through the gap between them.
 */
export const NOT_COMPARED = {
  User: [
    'id', // surrogate
    'email',
    'username',
    'passwordHash',
    'role',
    'firstName',
    'lastName',
    'isDemo',
    'totpSecret',
    'totpEnabled',
    'recoveryCodes',
    'totpLastStep',
    'resetTokenHash',
    'resetTokenExpiresAt',
    'createdAt',
    'updatedAt',
  ],
  Goal: ['id', 'userId', 'createdAt', 'updatedAt'],
  CourseProgress: ['id', 'userId', 'updatedAt'],
  UserAchievement: ['id', 'userId'],
  ApiKey: ['id', 'userId', 'keyHash', 'createdAt'],
  RefreshToken: [
    'id',
    'userId',
    'tokenHash',
    'expiresAt',
    'revokedAt',
    'userAgent',
    'ip',
    'createdAt',
  ],
  Account: ['id', 'userId', 'createdAt', 'updatedAt'],
  Asset: ['id', 'userId', 'composition', 'compositionFetchedAt', 'createdAt', 'updatedAt'],
  Trade: ['id', 'userId', 'createdAt'],
  Holding: ['id', 'createdAt', 'updatedAt'],
  ManualBalance: ['id', 'createdAt'],
  DeletedTransaction: ['id'],
  Transaction: ['id', 'createdAt'],
  Category: ['id', 'userId'],
  CategoryRule: ['id', 'userId', 'createdAt'],
  PriceHistory: ['id'],
  NetWorthSnapshot: ['id', 'userId', 'createdAt'],
  HandOver: ['id', 'userId', 'updatedAt'],
  LifeEvent: ['id', 'userId', 'createdAt', 'updatedAt'],
  Relay: [
    'id',
    'userId',
    'relativeName',
    'relativeEmail',
    'confirmedAt',
    'inviteTokenHash',
    'code',
    'withExport',
    'silenceDays',
    'lastAliveAt',
    'stage',
    'stageAt',
    'aliveTokenHash',
    'dossierTokenHash',
    'checkedAt',
    'createdAt',
  ],
  RelayEvent: ['id', 'userId', 'at', 'kind', 'detail'],
  // A link is never restored: one the reader revoked must not come back to life.
  ShareLink: [
    'id',
    'userId',
    'note',
    'tokenHash',
    'token',
    'charts',
    'mode',
    'code',
    'codeFailures',
    'lockedAt',
    'expiresAt',
    'revokedAt',
    'openCount',
    'lastOpenedAt',
    'createdAt',
  ],
  // The three pieces of one secret. What a sealed file carries is the secret itself,
  // decrypted on the way out and re-encrypted under the key of whatever instance the
  // restore lands on, so the ciphertext is expected to differ and comparing it would
  // report a gap that is the design. The plaintext is compared through the API instead.
  Credential: ['id', 'userId', 'ciphertext', 'iv', 'authTag', 'createdAt', 'updatedAt'],
  // Not a reader's data at all: it belongs to whoever runs the server.
  AppSetting: ['key', 'value', 'updatedAt'],
};

/**
 * What a restore is entitled to give back, table by table. This is the inventory the
 * objective asks for, and it is the bench's own expectation rather than a paragraph
 * beside it: a table that says `never` and comes back anyway fails the run, and so does
 * one that says `carried` and comes back short.
 *
 *  - `carried`   the file holds it in both scopes, and the gap has to be zero.
 *  - `scope`     the file holds it at `full` only. At `personal` the target stays empty.
 *  - `sealed`    the file holds it only under a passphrase. A plain file leaves it behind.
 *  - `never`     no export carries it, in any shape, and no restore may write it.
 *  - `session`   bookkeeping of the browser doing the restore. Counted, never asserted.
 */
export const EXPECTATION = {
  User: 'carried',
  Goal: 'carried',
  CourseProgress: 'carried',
  Account: 'carried',
  Asset: 'carried',
  Trade: 'carried',
  Holding: 'carried',
  ManualBalance: 'carried',
  DeletedTransaction: 'carried',
  Transaction: 'carried',
  Category: 'carried',
  CategoryRule: 'carried',
  UserAchievement: 'scope',
  NetWorthSnapshot: 'scope',
  PriceHistory: 'scope',
  Credential: 'sealed',
  ApiKey: 'never',
  AppSetting: 'never',
  RefreshToken: 'session',
  HandOver: 'carried',
  LifeEvent: 'carried',
  Relay: 'never',
  RelayEvent: 'never',
  ShareLink: 'never',
};

/**
 * Rows the restore answers for itself, which this bench is told to expect rather than
 * to report.
 *
 * `POST /data/import` recomputes the net-worth point of the day once the rows have
 * landed, and that is deliberate: the file's own point of today was taken
 * on the exporting machine, against prices that machine could reach, and the point worth
 * keeping is this instance's reading of the rows it now holds. Nothing is lost, one row
 * is replaced by a better one. Every other day of the history is restored untouched.
 *
 * So the point of the day is set aside on both sides before anything is compared, and
 * the count is printed rather than swallowed: a run on a base whose valuation differs
 * from the exporter's is a clean run, and a bench that silently dropped rows would be
 * the census that reads as a clean bill.
 */
const REWRITTEN = {
  NetWorthSnapshot: (row) => typeof row.date === 'string' && row.date.startsWith(utcDay()),
};

/** Today, as the census writes a date: the day of the point the import recomputes. */
function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Takes the declared rewritten rows out of a census, and says what it took, so the
 * report can state it. The census is edited in place: nothing downstream should ever
 * see one list and compare another.
 */
function setAsideRewritten(cens) {
  const aside = [];
  for (const [model, isRewritten] of Object.entries(REWRITTEN)) {
    const rows = cens[model] ?? [];
    const kept = rows.filter((r) => !isRewritten(r));
    if (kept.length !== rows.length) aside.push(`${model}: ${rows.length - kept.length}`);
    cens[model] = kept;
  }
  return aside;
}

/**
 * A bank link is the reader's session at their bank, and only a sealed file carries it: a
 * plain one writes the account as kept by hand (`DataIoService.export`). The source is read
 * that way before it is compared, as the export promises it, rather than reported as a gap.
 */
function unlinkBanks(cens) {
  cens.Account = cens.Account.map((a) =>
    a.connectorMeta?.provider === 'enablebanking'
      ? { ...a, syncMode: 'manual', connectorMeta: null }
      : a,
  );
}

/** A foreign key is compared as what it points at, never as a pair of ids. */
const NATURALIZED = {
  Goal: { accountIds: 'accountNames' },
  Account: { linkedAccountId: 'linkedAccountName' },
  Trade: { accountId: 'accountName', assetId: 'assetKey' },
  Holding: { accountId: 'accountName', assetId: 'assetKey' },
  ManualBalance: { accountId: 'accountName' },
  DeletedTransaction: { accountId: 'accountName' },
  Transaction: { accountId: 'accountName', categoryId: 'categoryName' },
  Category: { parentId: 'parentName' },
  CategoryRule: { categoryId: 'categoryName' },
  PriceHistory: { assetId: 'assetKey' },
  LifeEvent: { accountId: 'accountName' },
};

/** Money columns, summed as well as compared one by one: a total is the cheap check. */
const MONEY = {
  Goal: ['targetAmount', 'monthlyExpenses', 'contributionAmount'],
  Account: ['costBasis', 'contributionsEur', 'loanOriginalPrincipal'],
  Trade: ['quantity', 'unitPrice', 'amount', 'fee'],
  Holding: ['quantity', 'costBasis', 'feesTotal'],
  ManualBalance: ['balance'],
  Transaction: ['amount', 'fee', 'tax'],
  PriceHistory: ['price'],
  NetWorthSnapshot: ['gross', 'liabilities', 'net'],
};

const SCALARS = new Set([
  'String',
  'Int',
  'Boolean',
  'DateTime',
  'Decimal',
  'Json',
  'Float',
  'BigInt',
  'Bytes',
]);

/** The scalar columns of every model, read out of the schema rather than typed here. */
function schemaColumns() {
  const schema = readFileSync(join(API_DIR, 'prisma', 'schema.prisma'), 'utf8');
  const models = new Map();
  for (const m of schema.matchAll(/^model (\w+) \{(.*?)^\}/gms)) {
    const columns = [];
    for (const raw of m[2].split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
      const [name, type] = line.split(/\s+/);
      if (!name || !type) continue;
      if (SCALARS.has(type.replace(/[(?[].*/, ''))) columns.push(name);
    }
    models.set(m[1], columns);
  }
  return models;
}

/**
 * The columns this bench compares, per model, and the guard that keeps the two lists
 * honest. A column on neither list is the failure this function exists for.
 */
export function comparedColumns() {
  const models = schemaColumns();
  const unknownModel = [...models.keys()].filter((m) => !NOT_COMPARED[m]);
  if (unknownModel.length) {
    throw new Error(
      `schema.prisma declares ${unknownModel.join(', ')}, which this bench does not know. ` +
        `Say in NOT_COMPARED whether a backup carries its columns.`,
    );
  }
  const out = new Map();
  for (const [model, columns] of models) {
    const skip = new Set(NOT_COMPARED[model]);
    const stray = [...skip].filter((c) => !columns.includes(c));
    if (stray.length)
      throw new Error(`${model}: NOT_COMPARED names ${stray.join(', ')}, not a column.`);
    out.set(
      model,
      columns.filter((c) => !skip.has(c)),
    );
  }
  return out;
}

/**
 * A Date flattened to something two databases can be equal on. A numeric needs nothing:
 * `pg` hands it over as the text PostgreSQL prints, every digit of it.
 */
function flat(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(flat);
  if (typeof v === 'object') return v;
  return v;
}

/** Stable stringify, so two objects with the same content sort and compare the same. */
function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
    .join(',')}}`;
}

/**
 * `pg` reads a `timestamp`, which carries no zone, in the zone of the machine running this,
 * where the API writes and reads every one in UTC. Left alone, it would move every date of
 * the census by this machine's offset, and look for the point of the day on the wrong day.
 */
function utcTimestamps(types) {
  return {
    getTypeParser: (oid, format) =>
      oid === types.builtins.TIMESTAMP
        ? (text) => new Date(`${text.replace(' ', 'T')}Z`)
        : types.getTypeParser(oid, format),
  };
}

/** The reader signed up under that email, or undefined. */
async function userByEmail(client, email) {
  const { rows } = await client.query('SELECT id FROM "User" WHERE email = $1', [email]);
  return rows[0];
}

/**
 * Everything one reader owns, table by table, with the ids turned into names.
 *
 * `client` is a `pg` client rather than the API's own, whose SQL is a tagged template that
 * takes no table name and wants a codec named for every column it returns: here a
 * `SELECT *` comes back whole, whatever columns the schema holds.
 */
export async function census(client, userId) {
  const cols = comparedColumns();
  const q = async (sql, ...p) => (await client.query(sql, p)).rows;

  const cats = await q('SELECT * FROM "Category" WHERE "userId" = $1', userId);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const assets = await q('SELECT * FROM "Asset" WHERE "userId" = $1', userId);
  const assetKey = new Map(
    assets.map((a) => [
      a.id,
      [a.kind, a.isin, a.ticker, a.coingeckoId, a.name, a.currency].join('|'),
    ]),
  );
  const accounts = await q('SELECT * FROM "Account" WHERE "userId" = $1', userId);
  const accName = new Map(accounts.map((a) => [a.id, a.name]));
  const accIds = accounts.map((a) => a.id);
  const assetIds = assets.map((a) => a.id);

  const naturalize = (model, column, value) => {
    const as = NATURALIZED[model]?.[column];
    if (!as) return [column, flat(value)];
    if (column === 'accountIds')
      return [as, (value ?? []).map((id) => accName.get(id) ?? `?${id}`).sort()];
    if (column === 'assetId')
      return [as, value === null ? null : (assetKey.get(value) ?? `?${value}`)];
    if (column === 'categoryId')
      return [as, value === null ? null : (catName.get(value) ?? `?${value}`)];
    if (column === 'parentId')
      return [as, value === null ? null : (catName.get(value) ?? `?${value}`)];
    return [as, value === null ? null : (accName.get(value) ?? `?${value}`)];
  };

  const project = (model, rows) =>
    rows
      .map((r) => Object.fromEntries(cols.get(model).map((c) => naturalize(model, c, r[c]))))
      .map((r) => ({ row: r, key: stable(r) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map((x) => x.row);

  const byAccount = (table) =>
    accIds.length
      ? q(`SELECT * FROM "${table}" WHERE "accountId" = ANY($1::text[])`, accIds)
      : Promise.resolve([]);

  const out = {
    User: project('User', await q('SELECT * FROM "User" WHERE id = $1', userId)),
    Goal: project('Goal', await q('SELECT * FROM "Goal" WHERE "userId" = $1', userId)),
    CourseProgress: project(
      'CourseProgress',
      await q('SELECT * FROM "CourseProgress" WHERE "userId" = $1', userId),
    ),
    UserAchievement: project(
      'UserAchievement',
      await q('SELECT * FROM "UserAchievement" WHERE "userId" = $1', userId),
    ),
    ApiKey: project('ApiKey', await q('SELECT * FROM "ApiKey" WHERE "userId" = $1', userId)),
    RefreshToken: project(
      'RefreshToken',
      await q('SELECT * FROM "RefreshToken" WHERE "userId" = $1', userId),
    ),
    Account: project('Account', accounts),
    Asset: project('Asset', assets),
    Trade: project('Trade', await q('SELECT * FROM "Trade" WHERE "userId" = $1', userId)),
    Holding: project('Holding', await byAccount('Holding')),
    ManualBalance: project('ManualBalance', await byAccount('ManualBalance')),
    DeletedTransaction: project('DeletedTransaction', await byAccount('DeletedTransaction')),
    Transaction: project('Transaction', await byAccount('Transaction')),
    Category: project('Category', cats),
    CategoryRule: project(
      'CategoryRule',
      await q('SELECT * FROM "CategoryRule" WHERE "userId" = $1', userId),
    ),
    PriceHistory: project(
      'PriceHistory',
      assetIds.length
        ? await q('SELECT * FROM "PriceHistory" WHERE "assetId" = ANY($1::text[])', assetIds)
        : [],
    ),
    NetWorthSnapshot: project(
      'NetWorthSnapshot',
      await q('SELECT * FROM "NetWorthSnapshot" WHERE "userId" = $1', userId),
    ),
    Credential: project(
      'Credential',
      await q('SELECT * FROM "Credential" WHERE "userId" = $1', userId),
    ),
    HandOver: project('HandOver', await q('SELECT * FROM "HandOver" WHERE "userId" = $1', userId)),
    LifeEvent: project(
      'LifeEvent',
      await q('SELECT * FROM "LifeEvent" WHERE "userId" = $1', userId),
    ),
    Relay: project('Relay', await q('SELECT * FROM "Relay" WHERE "userId" = $1', userId)),
    RelayEvent: project(
      'RelayEvent',
      await q('SELECT * FROM "RelayEvent" WHERE "userId" = $1', userId),
    ),
    ShareLink: project(
      'ShareLink',
      await q('SELECT * FROM "ShareLink" WHERE "userId" = $1', userId),
    ),
    AppSetting: [],
  };
  return out;
}

/**
 * The eighteen decimals a holding's quantity is allowed, which is the widest scale any
 * Decimal column in the schema declares. Every figure below is added as an integer of
 * that many places, so no total this bench prints is ever the result of a rounding.
 */
const SCALE = 18;

/**
 * A stored decimal as an exact integer of 1e-18 units, read from the text PostgreSQL prints
 * for a numeric: a sign, the digits, and those after the point, never an exponent.
 */
function scaled(value) {
  const s = String(value).trim();
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) throw new Error(`Not a figure this bench can add: ${s}`);
  const [, sign, int, frac = ''] = m;
  if (/[1-9]/.test(frac.slice(SCALE))) throw new Error(`${s} carries more than ${SCALE} decimals.`);
  return BigInt(`${sign}${int || '0'}${frac.slice(0, SCALE).padEnd(SCALE, '0')}`);
}

/** Every money column of a table, added up exactly, as the cheap second opinion. */
function totals(cens) {
  const out = {};
  for (const [model, columns] of Object.entries(MONEY)) {
    for (const c of columns) {
      let sum = 0n;
      let seen = 0;
      for (const row of cens[model] ?? []) {
        if (row[c] === null || row[c] === undefined) continue;
        seen += 1;
        sum += scaled(row[c]);
      }
      if (seen) out[`${model}.${c}`] = sum.toString();
    }
  }
  return out;
}

/* -------------------------------------------------------------------- the walk */

/** A cookie jar the size this needs: the API answers with two, and wants them back. */
function jar() {
  const cookies = new Map();
  return {
    take(res) {
      for (const raw of res.headers.getSetCookie?.() ?? []) {
        const [pair] = raw.split(';');
        const i = pair.indexOf('=');
        cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
    },
    header() {
      return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    },
  };
}

async function call(j, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(j.header() ? { Cookie: j.header() } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  j.take(res);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 400)}`);
  return json;
}

/**
 * Signing in, second factor included.
 *
 * The API answers `401 {totpRequired: true}` rather than a session when the reader has
 * one, so a bench that only knows a password stops at the door of exactly the readers
 * whose backup is worth the most care.
 */
async function signIn(j, identifier, password) {
  const first = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  j.take(first);
  if (first.ok) return;
  const body = await first.text();
  if (!body.includes('totpRequired')) throw new Error(`login -> ${first.status} ${body}`);
  if (!TOTP) {
    throw new Error(
      `${identifier} has a second factor. Pass --totp with the base32 secret their ` +
        'authenticator holds.',
    );
  }
  const require = createRequire(join(API_DIR, 'package.json'));
  const { generateSync } = require('otplib');
  // A code is one-time in fact and not only by contract: the API remembers the last time
  // step it accepted and refuses anything at or below it. So two sign-ins inside the same
  // thirty seconds present the same code, and the second is turned away as the replay it
  // is, which is exactly what three runs of this bench in a row look like.
  //
  // The answer is not to wait the step out. `generateSync` takes an `epoch` in seconds,
  // so a code a step ahead is mintable now, and the drift tolerance of one step accepts
  // it on arrival while it sits above the watermark on either side of the boundary. Same
  // trick as `nextCodeFor` in totp-disable.live.test.ts, and thirty seconds cheaper.
  const now = Math.floor(Date.now() / 1000);
  for (const epoch of [now, now + 30]) {
    try {
      await call(j, 'POST', '/auth/login', {
        identifier,
        password,
        code: generateSync({ secret: TOTP, epoch }),
      });
      return;
    } catch (e) {
      if (epoch !== now || !String(e).includes('totpRequired')) throw e;
    }
  }
}

/* -------------------------------------------------------------------- the diff */

/**
 * Where two censuses part, table by table, judged against what the table is entitled to.
 *
 * `verdict` is what the run turns on. A `carried` table has to come back whole; a
 * `never` one has to come back empty, which is the other half of the same promise:
 * the reader is owed the truth about what a backup does not hold, not only about what
 * it does.
 */
function compare(before, after, scope, sealed) {
  const rows = [];
  for (const model of Object.keys(before)) {
    const a = before[model];
    const b = after[model];
    const ka = a.map(stable);
    const kb = b.map(stable);
    const kbSet = new Set(kb);
    const kaSet = new Set(ka);
    const lost = a.filter((_, i) => !kbSet.has(ka[i]));
    const gained = b.filter((_, i) => !kaSet.has(kb[i]));
    const entitlement = EXPECTATION[model];
    const owed =
      entitlement === 'carried' ||
      (entitlement === 'scope' && scope === 'full') ||
      (entitlement === 'sealed' && sealed);

    let verdict;
    if (entitlement === 'session') verdict = 'non concerne';
    else if (owed) verdict = lost.length || gained.length ? 'ECART' : 'ecart nul';
    else verdict = b.length === 0 ? 'absent comme prevu' : 'ECART: revenu sans y avoir droit';

    rows.push({
      table: model,
      entitlement,
      owed,
      before: a.length,
      after: b.length,
      lost: lost.length,
      gained: gained.length,
      verdict,
      failed: verdict.startsWith('ECART'),
      samples: { lost: lost.slice(0, 3), gained: gained.slice(0, 3) },
    });
  }
  return rows;
}

/**
 * The totals that do not agree, over the tables this file was entitled to carry.
 *
 * A table the scope leaves behind has no total on the far side, and reporting that as a
 * gap turns a `personal` export working exactly as designed into four red lines. The
 * entitlement is the same one the table above is judged on, so the two can never say
 * different things about the same table.
 */
function compareTotals(a, b, owed) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return keys
    .filter((k) => owed.has(k.split('.')[0]))
    .filter((k) => a[k] !== b[k])
    .map((k) => ({ figure: k, before: a[k] ?? '-', after: b[k] ?? '-' }));
}

/* -------------------------------------------------------------------- the main */

async function main() {
  if (!DB_URL || !USER || !PASSWORD) {
    console.error('Need --db, --user and --password. See the header of this file.');
    process.exit(2);
  }
  const require = createRequire(join(API_DIR, 'package.json'));
  const pg = require('pg');
  const client = new pg.Client({ connectionString: DB_URL, types: utcTimestamps(pg.types) });
  await client.connect();
  mkdirSync(OUT, { recursive: true });

  const source = await userByEmail(client, USER);
  if (!source) throw new Error(`No user ${USER} in that database.`);

  console.log(`# aller-retour: ${LABEL}, scope ${SCOPE}${PASSPHRASE ? ', scelle' : ''}`);

  const before = await census(client, source.id);
  const asideBefore = setAsideRewritten(before);
  if (!PASSPHRASE) unlinkBanks(before);
  const beforeTotals = totals(before);

  const src = jar();
  await signIn(src, USER, PASSWORD);
  const file = PASSPHRASE
    ? await call(src, 'POST', '/data/export', { scope: SCOPE, passphrase: PASSPHRASE })
    : await call(src, 'GET', `/data/export?scope=${encodeURIComponent(SCOPE)}`);
  writeFileSync(join(OUT, `${LABEL}-export.json`), JSON.stringify(file, null, 2));

  // The target: a reader registered for this run. An account nobody has touched is the
  // empty instance the objective asks for, and registering one destroys nothing.
  const stamp = `${LABEL}-${process.pid}`.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  const email = `roundtrip-${stamp}@bench.invalid`;
  const password = 'AllerRetourDuBanc2026!';
  const dst = jar();
  await call(dst, 'POST', '/auth/register', {
    email,
    username: `rt${stamp}`.slice(0, 30),
    password,
  });
  const target = await userByEmail(client, email);
  if (!target) throw new Error('The registration answered but wrote no user.');

  const report = await call(
    dst,
    'POST',
    '/data/import',
    PASSPHRASE ? { ...file, passphrase: PASSPHRASE } : file,
  );
  writeFileSync(join(OUT, `${LABEL}-import-report.json`), JSON.stringify(report, null, 2));

  const after = await census(client, target.id);
  const asideAfter = setAsideRewritten(after);
  const afterTotals = totals(after);
  writeFileSync(join(OUT, `${LABEL}-before.json`), JSON.stringify(before, null, 2));
  writeFileSync(join(OUT, `${LABEL}-after.json`), JSON.stringify(after, null, 2));

  const gaps = compare(before, after, SCOPE, Boolean(PASSPHRASE));
  const moneyGaps = compareTotals(
    beforeTotals,
    afterTotals,
    new Set(gaps.filter((g) => g.owed).map((g) => g.table)),
  );

  console.log('\n| table | droit | avant | apres | perdues | ajoutees | verdict |');
  console.log('| --- | --- | ---: | ---: | ---: | ---: | --- |');
  for (const g of gaps) {
    console.log(
      `| ${g.table} | ${g.entitlement} | ${g.before} | ${g.after} | ${g.lost} | ${g.gained} | ${g.verdict} |`,
    );
  }

  if (asideBefore.length || asideAfter.length) {
    console.log('\n## reecrit par la restauration, et attendu');
    console.log(
      `- le point du jour (${utcDay()}): ${asideBefore.join(', ') || 'aucun'} a la source, ` +
        `${asideAfter.join(', ') || 'aucun'} apres restauration. Hors comparaison.`,
    );
  }

  const notCarried = gaps.filter((g) => !g.owed && g.entitlement !== 'session');
  if (notCarried.length) {
    console.log('\n## ce que ce fichier ne rapporte pas');
    for (const g of notCarried) {
      console.log(
        `- ${g.table} (${g.entitlement}): ${g.before} lignes a la source, ${g.after} apres restauration`,
      );
    }
  }

  if (moneyGaps.length) {
    console.log('\n## totaux qui ne se retrouvent pas');
    for (const m of moneyGaps) console.log(`- ${m.figure}: ${m.before} -> ${m.after}`);
  }

  // The second restore, judged against the first rather than against the source: a file
  // that lands twice must leave the reader exactly where the first landing left them.
  let twiceGaps = null;
  let secondReport = null;
  if (TWICE) {
    secondReport = await call(
      dst,
      'POST',
      '/data/import',
      PASSPHRASE ? { ...file, passphrase: PASSPHRASE } : file,
    );
    const again = await census(client, target.id);
    setAsideRewritten(again);
    writeFileSync(join(OUT, `${LABEL}-after-twice.json`), JSON.stringify(again, null, 2));
    twiceGaps = compare(after, again, SCOPE, Boolean(PASSPHRASE));
    const moved = twiceGaps.filter((g) => g.failed);
    console.log('\n## le meme fichier restaure une seconde fois');
    console.log('\n| table | apres 1 | apres 2 | ajoutees | verdict |');
    console.log('| --- | ---: | ---: | ---: | --- |');
    for (const g of twiceGaps) {
      console.log(
        `| ${g.table} | ${g.before} | ${g.after} | ${g.gained} | ${g.failed ? 'ECART' : 'inchange'} |`,
      );
    }
    for (const g of moved) {
      for (const r of g.samples.gained) console.log(`  + ${g.table}: ${stable(r).slice(0, 300)}`);
    }
  }

  const failed = [...gaps, ...(twiceGaps ?? [])].filter((g) => g.failed);
  if (failed.length) {
    console.log('\n## ce qui ne revient pas');
    for (const g of failed) {
      console.log(`\n### ${g.table}: ${g.lost} perdues, ${g.gained} ajoutees`);
      for (const r of g.samples.lost) console.log(`  - perdue: ${stable(r).slice(0, 400)}`);
      for (const r of g.samples.gained) console.log(`  + ajoutee: ${stable(r).slice(0, 400)}`);
    }
  }

  writeFileSync(
    join(OUT, `${LABEL}-gaps.json`),
    JSON.stringify(
      {
        label: LABEL,
        scope: SCOPE,
        sealed: Boolean(PASSPHRASE),
        gaps,
        moneyGaps,
        report,
        twiceGaps,
        secondReport,
      },
      null,
      2,
    ),
  );

  await client.end();
  const clean = failed.length === 0 && moneyGaps.length === 0;
  console.log(
    `\n${clean ? 'ecart nul partout' : `${failed.length} tables et ${moneyGaps.length} totaux en ecart`}`,
  );
  console.log(`fichiers dans ${OUT}`);
  process.exit(clean ? 0 : 1);
}

// Imported by a unit test for its lists, so it runs only when node is handed this file.
if (realpathSync(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
