import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { toBig } from '../prisma/columns';
import { openDatabase, type Db } from '../prisma/db';
import { AccountsService } from './accounts.service';
import { PositionsService } from '../positions/positions.service';

/**
 * What the column really does with an amount, against a real PostgreSQL.
 *
 * `line-creation.test.ts` proves the half that belongs to this code: the accepted shape,
 * the conversion of a number, and the figure handed to the client with every digit. The
 * other half is written in the column type and no double can settle it: whether an
 * eighteen-decimal string arrives whole, whether it comes back whole, what one decimal too
 * many becomes, what happens when an amount is wider than its column, and which spelling
 * the column hands a figure back in, since the key surface recognises a purchase by its
 * figures. Five decisions rest on those answers, so all five are measured here rather than
 * assumed.
 *
 * Skipped while `LIVE_DB_URL` is unset. From the repository root, with a free port and a
 * container of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-decimals -e POSTGRES_USER=dec -e POSTGRES_PASSWORD=dec \
 *     -e POSTGRES_DB=dec -p 55437:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://dec:dec@127.0.0.1:55437/dec?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma7 migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/accounts/decimal-columns.live.test.ts
 *
 *   docker rm -fv badlen-db-decimals
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const unreachable = null as never;

let db: Db;
let accounts: AccountsService;
let positions: PositionsService;
let userId = '';
let accountId = '';

/** The stored value as PostgreSQL itself prints it, not as the client re-renders it. */
async function stored(column: 'Holding.quantity' | 'ManualBalance.balance', id: string) {
  const rows = await db.query(
    (column === 'Holding.quantity'
      ? db.raw.sql`SELECT quantity::text AS v FROM "Holding" WHERE id = ${id}`
      : db.raw.sql`SELECT balance::text AS v FROM "ManualBalance" WHERE id = ${id}`
    )
      .returnsRow({ v: 'pg/text@1' })
      .build(),
  );
  return rows[0]!.v;
}

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  db = openDatabase(LIVE_DB_URL);
  accounts = new AccountsService(
    db,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
    unreachable,
  );
  positions = new PositionsService(db, unreachable);
  const user = await db.orm.public.User.create({
    email: `decimals-${Date.now()}@example.test`,
    passwordHash: 'x',
    username: 'dec',
  });
  userId = user.id;
  const account = await db.orm.public.Account.create({
    userId,
    name: 'Grimoire',
    type: 'crypto_wallet',
    currency: 'EUR',
  });
  accountId = account.id;
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  if (userId) await db.orm.public.User.where({ id: userId }).deleteAndCount();
  await db.close();
});

describe.skipIf(!LIVE_DB_URL)('What the column really keeps', () => {
  it('keeps the eighteen decimals of a quantity written as a string', async () => {
    const asset = await db.orm.public.Asset.create({
      userId,
      kind: 'crypto',
      name: 'BTC',
      ticker: 'BTC',
      currency: 'EUR',
    });
    const exact = '0.123456789012345678';
    const holding = await db.orm.public.Holding.create({
      accountId,
      assetId: asset.id,
      quantity: toBig(exact),
    });
    // Decimal(38,18): the eighteenth decimal is the last one the column has room for,
    // and the reason the pattern stops there rather than at an arbitrary count.
    expect(await stored('Holding.quantity', holding.id)).toBe(exact);

    // And the way back, which is the half a write-only check cannot see: the positions
    // route states the quantity as a decimal string, so the figure the reader typed is
    // the figure they are given. As a JSON number it came back 0.12345678901234568,
    // three digits short, because a number is a double by the time anything reads it.
    const row = (await positions.computeForUser(userId)).positions.find(
      (p) => p.id === holding.id,
    )!;
    expect(row.quantity).toBe(exact);
  });

  it('rounds one decimal too many instead of refusing, which is why the figure is quantized', async () => {
    // The asymmetry written into DecimalInput rests on this: PostgreSQL does not refuse
    // a value with more decimals than the column keeps, it rounds it, silently. So a
    // JSON number quantized on the way in lands exactly where it would have landed;
    // what changes is only that the rounding is now decided somewhere visible.
    const row = await accounts.addBalance(userId, accountId, {
      balance: '33.333' as string,
      date: '2026-03-02',
    });
    expect(await stored('ManualBalance.balance', row.id)).toBe('33.33');
  });

  it('recognises a purchase the column hands back in another spelling', async () => {
    const pea = await db.orm.public.Account.create({
      userId,
      name: 'Titres',
      type: 'pea',
      currency: 'EUR',
    });
    await db.orm.public.Asset.create({
      userId,
      kind: 'etf',
      isin: 'ZZTESTETF018',
      name: 'Indice ZZ',
      currency: 'EUR',
    });
    const call = {
      isin: 'ZZTESTETF018',
      quantity: '12.5',
      costBasis: '1000.00',
      entryDate: '2026-02-03',
    };
    const held = async () =>
      (
        await db.orm.public.Holding.where({ accountId: pea.id }).aggregate((a) => ({
          n: a.count(),
        }))
      ).n;

    const first = await accounts.addHolding(userId, pea.id, call, true);
    // Decimal(38,18) hands the quantity back padded, which is the spelling a fake never
    // produces and the one a fingerprint compared as text would read as a second
    // purchase. Through Decimal the two are one.
    expect(await stored('Holding.quantity', first.id)).toBe('12.500000000000000000');

    const again = await accounts.addHolding(userId, pea.id, call, true);
    expect(again.id).toBe(first.id);
    expect(await held()).toBe(1);

    // And the reader who really did buy the same thing twice that day says so, on a call
    // as replayable as the first.
    await accounts.addHolding(userId, pea.id, { ...call, occurrence: 2 }, true);
    await accounts.addHolding(userId, pea.id, { ...call, occurrence: 2 }, true);
    expect(await held()).toBe(2);
  });

  it('rejects an amount wider than its column, which the shape check catches first', async () => {
    // Thirty-seven integer digits on a Decimal(38,2). Before the pattern was bounded,
    // this body reached PostgreSQL and came back as a numeric overflow, which the API
    // has nothing to catch: a 500 for what is plainly a bad request.
    await expect(
      accounts.addBalance(userId, accountId, { balance: '9'.repeat(37), date: '2026-03-03' }),
    ).rejects.toThrow(/overflow|numeric/i);
  });
});
