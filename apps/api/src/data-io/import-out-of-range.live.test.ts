import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DataIoController } from './data-io.controller';
import { DataIoService } from './data-io.service';
import type { ImportableExport } from './export-format';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { BackupCryptoService } from '../crypto/backup-crypto.service';
import { AchievementsService } from '../achievements/achievements.service';
import { SnapshotsService } from '../accounts/snapshots.service';
import { ValuationService } from '../accounts/valuation.service';
import { toBig } from '../prisma/columns';
import { openDatabase, type Db } from '../prisma/db';
import type { WipeService } from './wipe.service';
import type { PriceService } from '../integrations/price.service';
import type { EtfPriceService } from '../integrations/etf-price.service';

/**
 * A restore that lands whole answers a success, even when the valuation it triggers is
 * too wide to record.
 *
 * `POST /data/import` recomputes today's net-worth point once the rows are in, and that
 * point goes into a Decimal(38,2) column: 36 digits. A holding is a Decimal(38,18)
 * quantity times a Decimal(38,8) price, so two figures the schema accepts on their own
 * multiply to fifty digits, and PostgreSQL answers a numeric overflow the route used to
 * let out as a 500. The reader saw a server failure over a database holding every row of
 * their backup, and the natural thing to do about a failed restore is to run it again.
 *
 * It has to be live: the overflow is the column's answer and not the code's, so it is
 * PostgreSQL's own columns that have to refuse it. It has to go through the
 * controller: the service restores and returns, and the recomputation is one line above
 * it that only the HTTP path ever runs, which is why the roundtrip suite next door stays
 * green on the same commit.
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

/** The widest each column takes: 20 integer digits of quantity, 30 of unit price. */
const QUANTITY = '99999999999999999999';
const PRICE = '999999999999999999999999999999';

let db: Db;
let dataIo: DataIoService;
let controller: DataIoController;

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  db = openDatabase(LIVE_DB_URL);
  dataIo = new DataIoService(db, secretCrypto, new BackupCryptoService());
  const snapshots = new SnapshotsService(
    db,
    new ValuationService(db),
    // Prices are only read by the backfill, and this route never calls it.
    null as unknown as PriceService,
    null as unknown as EtfPriceService,
  );
  controller = new DataIoController(
    dataIo,
    // `DELETE /data/financial` is the only route that reaches it.
    null as unknown as WipeService,
    new AchievementsService(db),
    snapshots,
    null as never,
  );
});

afterAll(async () => {
  if (LIVE_DB_URL) await db.close();
});

async function n(counted: PromiseLike<{ n: number }>): Promise<number> {
  return (await counted).n;
}

/** A reader holding one line worth more than any money column can write. */
async function outsizedPortfolio(tag: string): Promise<string> {
  const user = await db.orm.public.User.create({
    email: `wide-${tag}@example.test`,
    username: `wide${tag}`,
    passwordHash: 'x',
  });
  const account = await db.orm.public.Account.create({
    userId: user.id,
    name: 'Securities account',
    type: 'brokerage',
    currency: 'EUR',
  });
  const asset = await db.orm.public.Asset.create({
    userId: user.id,
    kind: 'stock',
    ticker: `W${tag.slice(-8)}`,
    name: 'Sample SA',
  });
  await db.orm.public.Holding.create({
    accountId: account.id,
    assetId: asset.id,
    quantity: toBig(QUANTITY),
    costBasis: toBig('1'),
  });
  await db.orm.public.PriceHistory.create({
    assetId: asset.id,
    date: new Date(),
    price: toBig(PRICE),
    currency: 'EUR',
  });
  return user.id;
}

describe.skipIf(!LIVE_DB_URL)('a restore whose valuation overflows the column', () => {
  it('answers the report, keeps every row, and names the point it could not take', async () => {
    const tag = `${Date.now()}`;
    const sourceId = await outsizedPortfolio(tag);
    const file = (await dataIo.export(sourceId, 'full')) as unknown as ImportableExport;

    const target = await db.orm.public.User.create({
      email: `into-${tag}@example.test`,
      username: `into${tag}`,
      passwordHash: 'x',
    });

    const report = await controller.import({ id: target.id }, file);

    expect(report.restored.accounts).toBe(1);
    expect(report.restored.holdings).toBe(1);
    const { Account, Holding, NetWorthSnapshot } = db.orm.public;
    const owned = { userId: target.id };
    expect(await n(Account.where(owned).aggregate((a) => ({ n: a.count() })))).toBe(1);
    expect(
      await n(Holding.where((h) => h.account.some(owned)).aggregate((a) => ({ n: a.count() }))),
    ).toBe(1);

    const remark = report.skipped.find((s) => s.what === 'snapshots');
    expect(remark?.reason).toContain('patrimoine');
    expect(await n(NetWorthSnapshot.where(owned).aggregate((a) => ({ n: a.count() })))).toBe(0);
  });
});
