import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { runWithLocale } from '../common/request-locale';
import { PositionsController } from '../positions/positions.controller';
import { QuoteRefreshService } from '../positions/quote-refresh.service';
import { DataIoController } from '../data-io/data-io.controller';
import { ValuationService } from './valuation.service';
import { SnapshotsService } from './snapshots.service';
import { DashboardService } from './dashboard.service';
import type { AuthUser } from '../auth/decorators';
import { overWindow } from './period-param';

/**
 * The rule: a write that moves the figure takes a point of the curve before it answers.
 *
 * Fourteen routes applied it and two did not, and both of those were doors a reader
 * opens on purpose to make their figure move. The one this file is named after is the
 * refresh button on a stale row: the header climbed 2 000 EUR, the curve stayed on the
 * price that had just been replaced, and the pill whose only job is to say how much was
 * gained said +0,00 EUR next to it. The other is the restore, which writes the accounts,
 * the balances, the lines and the lots a point is made of.
 *
 * The state is what is asserted here, not the call: the figures a reader would read off
 * the screen after the click, taken from the very route the screen reads.
 *
 * That the rule holds on every other door is `badlen/take-the-point` in tools/eslint-rules.
 * It was two inventories in this file, read off the sources as text, and the text of a
 * commented-out call reads exactly like the call: `POST /accounts` stopped taking a point
 * with all 1 914 tests of this API still green. The rule finds a write by walking its call
 * chain back to `<client>.orm.public.<Model>`, so a write through a collection held in a
 * variable is one it does not see, and the writers write every table through the full chain.
 */

const ALICE = 'user-alice';
const TODAY = '2026-08-01';
const user = { id: ALICE } as AuthUser;
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** A PEA holding 100 shares bought for 9 000 EUR, quoted 90 for the last three days. */
async function world() {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: ALICE, email: 'alice@example.test', username: 'alice', passwordHash: 'x' },
  ]);
  await db.seed('Account', [
    { id: 'acc', userId: ALICE, name: 'PEA', type: 'pea', currency: 'EUR', costBasis: '9000' },
  ]);
  await db.seed('Asset', [
    {
      id: 'asset-etf',
      userId: ALICE,
      kind: 'etf',
      isin: 'ZZMAPMONDE17',
      ticker: 'MAPM.ZZ',
      coingeckoId: null,
      name: 'MSCI World',
      currency: 'EUR',
    },
    // The line the demo ships and nobody can price: held by its ISIN alone, so no
    // source is ever asked and no quote is ever written.
    {
      id: 'asset-fund',
      userId: ALICE,
      kind: 'fund',
      isin: 'ZZPRUDENT012',
      ticker: null,
      coingeckoId: null,
      name: 'Fonds Multisupport Prudent',
      currency: 'EUR',
    },
  ]);
  await db.seed('Holding', [
    {
      id: 'hold-etf',
      accountId: 'acc',
      assetId: 'asset-etf',
      quantity: '100',
      costBasis: '9000',
      entryDate: day('2024-01-02'),
      createdAt: day('2024-01-02'),
      worthlessAt: null,
    },
    {
      id: 'hold-fund',
      accountId: 'acc',
      assetId: 'asset-fund',
      quantity: '0',
      costBasis: null,
      entryDate: day('2024-01-02'),
      createdAt: day('2024-01-02'),
      worthlessAt: null,
    },
  ]);
  await db.seed(
    'PriceHistory',
    ['2026-07-29', '2026-07-30', '2026-07-31'].map((d, i) => ({
      id: `px-${i}`,
      assetId: 'asset-etf',
      date: day(d),
      price: '90',
      currency: 'EUR',
    })),
  );
  return db;
}

function stack(
  { db }: TestDatabase,
  quote: () => Promise<{ price: number; currency: string } | null>,
) {
  const etfPrice = { getQuote: vi.fn(quote), getHistory: vi.fn() };
  const price = { getCryptoPricesEur: vi.fn().mockResolvedValue({}) };
  const valuation = new ValuationService(db);
  const snapshots = new SnapshotsService(db, valuation, price as never, etfPrice as never);
  const positions = new PositionsController(
    { computeForUser: vi.fn(), getPosition: vi.fn(), getComposition: vi.fn() } as never,
    new QuoteRefreshService(db, etfPrice as never, price as never),
    { create: vi.fn(), update: vi.fn(), remove: vi.fn() } as never,
    snapshots,
  );
  const dashboard = new DashboardService(valuation, db, {
    curveOfCategories: vi.fn(),
    securedDebtOf: vi.fn().mockResolvedValue(null),
  } as never);
  return { snapshots, positions, dashboard, valuation, etfPrice };
}

/** What the wealth screen draws: the headline, the end of the curve and the pill. */
async function screen(dashboard: DashboardService) {
  const data = (await dashboard.build(ALICE, overWindow('1m'), null)) as {
    netWorth: { net: string };
    series: Array<{ date: string; net: string }>;
    change: { abs: string; pct: number; from: string | null } | null;
  };
  return {
    header: data.netWorth.net,
    lastPoint: data.series.at(-1)!,
    points: data.series.length,
    change: data.change,
  };
}

describe('POST /positions/:id/refresh: the quote it wrote reaches the curve', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T10:00:00.000Z`));
  });
  afterEach(() => vi.useRealTimers());

  /** The three days at 90, then today's live point: four points, all at 9 000. */
  async function history(snapshots: SnapshotsService) {
    await snapshots.rewriteFrom(ALICE, day('2024-01-01'));
    await snapshots.runForUser(ALICE);
  }

  it('moves the end of the curve and the pill by what the reader just gained', async () => {
    const db = await world();
    const { snapshots, positions, dashboard } = stack(db, () =>
      Promise.resolve({ price: 110, currency: 'EUR' }),
    );
    await history(snapshots);

    const before = await screen(dashboard);
    expect(before.header).toBe('9000.00');
    expect(before.lastPoint).toMatchObject({ date: TODAY, net: '9000' });
    expect(before.change).toMatchObject({ abs: '0', pct: 0 });

    await runWithLocale('en', () => positions.refresh(user, 'hold-etf'));

    const after = await screen(dashboard);
    // The 2 000 EUR the header gains is the whole of the defect: arriving alone, it
    // leaves a curve still ending at 9 000 beside a pill reading +0,00 EUR.
    expect(after.header).toBe('11000.00');
    expect(after.lastPoint).toMatchObject({ date: TODAY, net: '11000' });
    expect(after.change?.abs).toBe('2000');
    expect(after.change?.pct).toBeCloseTo(22.22, 2);
    // And it says since when: three days of history under a window of a month, so the
    // pill names the day it measures the 2 000 EUR from rather than claiming the month.
    expect(after.change?.from).toBe('2026-07-29');
    // The point of the day is corrected, never filed twice.
    expect(after.points).toBe(before.points);
  });

  it('answers the row with the new quote, exactly as it did before', async () => {
    const db = await world();
    const { positions } = stack(db, () => Promise.resolve({ price: 110, currency: 'EUR' }));

    const res = await runWithLocale('en', () => positions.refresh(user, 'hold-etf'));

    expect(res).toMatchObject({ price: 110, priceDate: TODAY, quoteCurrency: null });
  });

  it('takes no point on a line no source can price', async () => {
    const db = await world();
    const { snapshots, positions, dashboard, etfPrice } = stack(db, () =>
      Promise.resolve({ price: 110, currency: 'EUR' }),
    );
    await history(snapshots);
    const before = await screen(dashboard);

    await runWithLocale('en', () => positions.refresh(user, 'hold-fund'));

    // Nothing was asked and nothing was written, so there is nothing for a point to
    // record: a rule about writes that move the figure is not a rule about clicks.
    expect(etfPrice.getQuote).not.toHaveBeenCalled();
    expect(await screen(dashboard)).toEqual(before);
  });

  it('takes no point when the click is refused for being too soon', async () => {
    const db = await world();
    const { snapshots, positions, dashboard } = stack(db, () =>
      Promise.resolve({ price: 110, currency: 'EUR' }),
    );
    await history(snapshots);
    await runWithLocale('en', () => positions.refresh(user, 'hold-etf'));
    const after = await screen(dashboard);

    // The source answers 130 now, and the wait means nobody asks it.
    const refused = await runWithLocale('en', () => positions.refresh(user, 'hold-etf')).catch(
      (e: unknown) => e,
    );
    expect(refused).toMatchObject({ status: 429 });
    expect(await screen(dashboard)).toEqual(after);
  });

  it('takes the point on a foreign quote without inventing a movement', async () => {
    const db = await world();
    const { snapshots, positions, dashboard } = stack(db, () =>
      Promise.resolve({ price: 130, currency: 'USD' }),
    );
    await history(snapshots);

    await runWithLocale('en', () => positions.refresh(user, 'hold-etf'));

    // A dollar close is filed under its own currency and nothing here converts money,
    // so the line is still worth what its last euro price says. The point is taken
    // because a row was written; taking it moves no figure that did not move.
    const after = await screen(dashboard);
    expect(after.header).toBe('9000.00');
    expect(after.lastPoint).toMatchObject({ date: TODAY, net: '9000' });
    expect(after.change).toMatchObject({ abs: '0', pct: 0 });
  });
});

describe('POST /data/import: the restore takes the point of the day', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T10:00:00.000Z`));
  });
  afterEach(() => vi.useRealTimers());

  /**
   * A restore, reduced to the one thing this route has to answer for: it writes the
   * rows a point is made of. What it writes from a file is DataIoService's own suite;
   * here it writes an account and a balance into the same database the curve is read
   * from, which is what a `personal` file arriving on an empty install does.
   */
  function restoringController({ db, seed }: TestDatabase) {
    const valuation = new ValuationService(db);
    const snapshots = new SnapshotsService(
      db,
      valuation,
      { getCryptoPricesEur: vi.fn() } as never,
      { getHistory: vi.fn() } as never,
    );
    const dataIo = {
      import: vi.fn(async () => {
        await seed('Account', [
          {
            id: 'acc-restored',
            userId: ALICE,
            name: 'Livret A',
            type: 'savings',
            costBasis: null,
            archivedAt: null,
          },
        ]);
        await seed('ManualBalance', [
          {
            id: 'bal-restored',
            accountId: 'acc-restored',
            date: day('2026-07-15'),
            balance: '400000',
          },
        ]);
        return { restored: { accounts: 1, balances: 1 } };
      }),
    };
    const controller = new DataIoController(
      dataIo as never,
      { wipeFinancialData: vi.fn() } as never,
      { record: vi.fn() } as never,
      snapshots,
      {} as never,
    );
    return {
      controller,
      dashboard: new DashboardService(valuation, db, {
        curveOfCategories: vi.fn(),
        securedDebtOf: vi.fn().mockResolvedValue(null),
      } as never),
    };
  }

  it('leaves a restored wealth with a point instead of an empty curve', async () => {
    const db = await emptyDatabase();
    await db.seed('User', [
      { id: ALICE, email: 'alice@example.test', username: 'alice', passwordHash: 'x' },
    ]);
    const { controller, dashboard } = restoringController(db);

    expect((await screen(dashboard)).points).toBe(0);

    await controller.import(user, {} as never);

    // A `personal` file carries no history by construction, so without this the reader
    // read a correct 400 000 EUR over an empty chart until the nightly job ran.
    const after = await screen(dashboard);
    expect(after.header).toBe('400000.00');
    expect(after.lastPoint).toMatchObject({ date: TODAY, net: '400000' });
  });
});
