import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DataIoService } from './data-io.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { BackupCryptoService } from '../crypto/backup-crypto.service';
import { toBig } from '../prisma/columns';
import { openDatabase, type Db } from '../prisma/db';

/**
 * Two exports of one untouched portfolio are the same file, against a real PostgreSQL.
 *
 * This takes a server. The defect it guards is not in what the code computes but in what
 * the database is free to answer: an order by date alone leaves every same-day order of
 * one line tied, and a tie is returned in whatever order the scan and the sort happen to
 * produce. What moves that order is the planner's statistics and memory, seen from a
 * second connection, and the unit suites' in-process database has a single connection.
 *
 * Both halves matter. The first says what the order is: the same total order every screen
 * that walks the lots already reads them in. The second says the file does not move on its
 * own, and it is the one that shows the cost: a reader comparing yesterday's backup with
 * today's has to be reading a diff of what they changed.
 *
 * Skipped unless `LIVE_DB_URL` is set. From the repository root, with a free port and a
 * container of your own:
 *
 *   PG_PORT=55731 pnpm live
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

/** Not the key of any instance: nothing here depends on what it decrypts. */
const secretCrypto = new SecretCryptoService({
  getOrThrow: () => Buffer.alloc(32, 7).toString('base64'),
} as never);

const open = () => openDatabase(LIVE_DB_URL!);
const build = (d: Db) => new DataIoService(d, secretCrypto, new BackupCryptoService());

let db: Db;
let service: DataIoService;
let userId = '';

/** The day both orders below were passed, and the millisecond both were written in. */
const DAY = new Date('2026-03-04T00:00:00.000Z');
const WRITTEN = new Date('2026-03-04T10:00:00.000Z');

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  db = open();
  service = build(db);
});

afterAll(async () => {
  if (LIVE_DB_URL) await db.close();
});

/** A reader, an account and a security to hang the orders on. */
async function portfolio(tag: string): Promise<{ accountId: string; assetId: string }> {
  const user = await db.orm.public.User.create({
    email: `order-${tag}@example.test`,
    username: `order${tag}`,
    passwordHash: 'x',
  });
  userId = user.id;
  const account = await db.orm.public.Account.create({
    userId,
    name: 'Securities account',
    type: 'brokerage',
    currency: 'EUR',
  });
  const asset = await db.orm.public.Asset.create({
    userId,
    kind: 'equity',
    isin: `FR${tag.slice(-10)}`,
    name: 'Sample SA',
  });
  return { accountId: account.id, assetId: asset.id };
}

describe.skipIf(!LIVE_DB_URL)('the lots an export carries', () => {
  it('breaks a same-day tie the way every other read of the table does', async () => {
    const tag = `tie${Date.now()}`;
    const { accountId, assetId } = await portfolio(tag);
    const common = { userId, accountId, assetId, date: DAY, createdAt: WRITTEN, currency: 'EUR' };

    // Written in the order that leaves the total order reversed: the row the ids put
    // first is the row the table holds last.
    await db.orm.public.Trade.create({
      ...common,
      id: `${tag}-z`,
      side: 'sell',
      quantity: toBig('3'),
      unitPrice: toBig('12'),
      amount: toBig('36'),
    });
    await db.orm.public.Trade.create({
      ...common,
      id: `${tag}-a`,
      side: 'buy',
      quantity: toBig('10'),
      unitPrice: toBig('11'),
      amount: toBig('110'),
    });

    const out = await service.export(userId, 'personal');
    const trades = out.accounts[0]!.trades;
    expect(trades.map((t) => `${t.side} ${t.quantity}`)).toEqual(['buy 10', 'sell 3']);
  });

  it('answers the same file twice when nothing was written in between', async () => {
    const tag = `twice${Date.now()}`;
    const { accountId, assetId } = await portfolio(tag);
    await db.orm.public.Trade.createAndCount(
      Array.from({ length: 3000 }, (_, n) => ({
        userId,
        accountId,
        assetId,
        date: DAY,
        createdAt: WRITTEN,
        currency: 'EUR',
        id: `${tag}-${String(n).padStart(5, '0')}`,
        side: n % 2 === 0 ? 'buy' : 'sell',
        quantity: toBig(String(n + 1)),
        unitPrice: toBig('10'),
        amount: toBig('10'),
      })),
    );

    const file = async (s: DataIoService) =>
      JSON.stringify((await s.export(userId, 'personal')).accounts);
    const before = await file(service);

    // No row is touched between the two exports. What changes is only what the planner
    // knows and what it is given to sort with, which an autovacuum and a differently
    // tuned server do by themselves; on the partial order that was there before, the
    // second file came back with the same orders in another sequence.
    await db.execute(db.raw.sql`ANALYZE "Trade"`.affectedCount().build());
    // A raw template binds what it is given as a value, and a database name is an
    // identifier, so the server quotes its own name here.
    await db.execute(
      db.raw
        .sql`DO $$ BEGIN EXECUTE format('ALTER DATABASE %I SET work_mem = ''64kB''', current_database()); END $$`
        .affectedCount()
        .build(),
    );
    const other = open();
    try {
      const after = await file(build(other));
      expect(after).toBe(before);
    } finally {
      await other.close();
      await db.execute(
        db.raw
          .sql`DO $$ BEGIN EXECUTE format('ALTER DATABASE %I RESET work_mem', current_database()); END $$`
          .affectedCount()
          .build(),
      );
    }
  }, 120_000);
});
