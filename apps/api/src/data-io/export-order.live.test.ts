import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { DataIoService } from './data-io.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { BackupCryptoService } from '../crypto/backup-crypto.service';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Two exports of one untouched portfolio are the same file, against a real PostgreSQL.
 *
 * This cannot be proven against the test double. The defect it guards is not in what the
 * code computes but in what the database is free to answer: `orderBy: { date: 'asc' }`
 * leaves every same-day order of one line tied, and a tie is returned in whatever order
 * the scan and the sort happen to produce. The fake sorts a JavaScript array, which
 * `Array.prototype.sort` keeps stable, so it answers one order and would call the defect
 * fixed while it was not.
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

const open = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
const build = (p: PrismaClient) =>
  new DataIoService(p as unknown as PrismaService, secretCrypto, new BackupCryptoService());

let prisma: PrismaClient;
let service: DataIoService;
let userId = '';

/** The day both orders below were passed, and the millisecond both were written in. */
const DAY = new Date('2026-03-04T00:00:00.000Z');
const WRITTEN = new Date('2026-03-04T10:00:00.000Z');

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  prisma = open();
  service = build(prisma);
});

afterAll(async () => {
  if (LIVE_DB_URL) await prisma.$disconnect();
});

/** A reader, an account and a security to hang the orders on. */
async function portfolio(tag: string): Promise<{ accountId: string; assetId: string }> {
  const user = await prisma.user.create({
    data: { email: `order-${tag}@example.test`, username: `order${tag}`, passwordHash: 'x' },
  });
  userId = user.id;
  const account = await prisma.account.create({
    data: { userId, name: 'Securities account', type: 'brokerage', currency: 'EUR' },
  });
  const asset = await prisma.asset.create({
    data: { userId, kind: 'equity', isin: `FR${tag.slice(-10)}`, name: 'Sample SA' },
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
    await prisma.trade.create({
      data: {
        ...common,
        id: `${tag}-z`,
        side: 'sell',
        quantity: '3',
        unitPrice: '12',
        amount: '36',
      },
    });
    await prisma.trade.create({
      data: {
        ...common,
        id: `${tag}-a`,
        side: 'buy',
        quantity: '10',
        unitPrice: '11',
        amount: '110',
      },
    });

    const out = await service.export(userId, 'personal');
    const trades = out.accounts[0]!.trades;
    expect(trades.map((t) => `${t.side} ${t.quantity}`)).toEqual(['buy 10', 'sell 3']);
  });

  it('answers the same file twice when nothing was written in between', async () => {
    const tag = `twice${Date.now()}`;
    const { accountId, assetId } = await portfolio(tag);
    await prisma.trade.createMany({
      data: Array.from({ length: 3000 }, (_, n) => ({
        userId,
        accountId,
        assetId,
        date: DAY,
        createdAt: WRITTEN,
        currency: 'EUR',
        id: `${tag}-${String(n).padStart(5, '0')}`,
        side: n % 2 === 0 ? 'buy' : 'sell',
        quantity: String(n + 1),
        unitPrice: '10',
        amount: '10',
      })),
    });

    const file = async (s: DataIoService) =>
      JSON.stringify((await s.export(userId, 'personal')).accounts);
    const before = await file(service);

    // No row is touched between the two exports. What changes is only what the planner
    // knows and what it is given to sort with, which an autovacuum and a differently
    // tuned server do by themselves; on the partial order that was there before, the
    // second file came back with the same orders in another sequence.
    const [{ db }] = await prisma.$queryRawUnsafe<{ db: string }[]>(
      'SELECT current_database() AS db',
    );
    await prisma.$executeRawUnsafe('ANALYZE "Trade"');
    await prisma.$executeRawUnsafe(`ALTER DATABASE "${db}" SET work_mem = '64kB'`);
    const other = open();
    try {
      const after = await file(build(other));
      expect(after).toBe(before);
    } finally {
      await other.$disconnect();
      await prisma.$executeRawUnsafe(`ALTER DATABASE "${db}" RESET work_mem`);
    }
  }, 120_000);
});
