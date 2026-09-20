import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakePrisma } from '../common/fake-prisma';
import { runWithLocale } from '../common/request-locale';
import { PositionsController } from '../positions/positions.controller';
import { QuoteRefreshService } from '../positions/quote-refresh.service';
import { DataIoController } from '../data-io/data-io.controller';
import { ValuationService } from './valuation.service';
import { SnapshotsService } from './snapshots.service';
import { DashboardService } from './dashboard.service';
import type { AuthUser } from '../auth/decorators';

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
 */

const ALICE = 'user-alice';
const TODAY = '2026-08-01';
const user = { id: ALICE } as AuthUser;
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** A PEA holding 100 shares bought for 9 000 EUR, quoted 90 for the last three days. */
function world() {
  const db = new FakePrisma();
  db.seed('user', [{ id: ALICE, email: 'alice@example.test', role: 'user' }]);
  db.seed('account', [
    { id: 'acc', userId: ALICE, name: 'PEA', type: 'pea', currency: 'EUR', costBasis: '9000' },
  ]);
  db.seed('asset', [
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
  db.seed('holding', [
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
  db.seed(
    'priceHistory',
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

function stack(db: FakePrisma, quote: () => Promise<{ price: number; currency: string } | null>) {
  const prisma = db.client();
  const etfPrice = { getQuote: vi.fn(quote), getHistory: vi.fn() };
  const price = { getCryptoPricesEur: vi.fn().mockResolvedValue({}) };
  const valuation = new ValuationService(prisma);
  const snapshots = new SnapshotsService(prisma, valuation, price as never, etfPrice as never);
  const positions = new PositionsController(
    { computeForUser: vi.fn(), getPosition: vi.fn(), getComposition: vi.fn() } as never,
    new QuoteRefreshService(prisma, etfPrice as never, price as never),
    { create: vi.fn(), update: vi.fn(), remove: vi.fn() } as never,
    snapshots,
  );
  const dashboard = new DashboardService(valuation, prisma, {
    curveOfCategories: vi.fn(),
  } as never);
  return { prisma, snapshots, positions, dashboard, valuation, etfPrice };
}

/** What the wealth screen draws: the headline, the end of the curve and the pill. */
async function screen(dashboard: DashboardService) {
  const data = (await dashboard.build(ALICE, '1m', null)) as {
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
    const db = world();
    const { snapshots, positions, dashboard } = stack(db, () =>
      Promise.resolve({ price: 110, currency: 'EUR' }),
    );
    await history(snapshots);

    const before = await screen(dashboard);
    expect(before.header).toBe('9000.00');
    expect(before.lastPoint).toMatchObject({ date: TODAY, net: '9000.00' });
    expect(before.change).toMatchObject({ abs: '0', pct: 0 });

    await runWithLocale('en', () => positions.refresh(user, 'hold-etf'));

    const after = await screen(dashboard);
    // The 2 000 EUR the header gains is the whole of the defect: it used to arrive
    // alone, on a curve that still ended at 9 000 and beside a pill reading +0,00 EUR.
    expect(after.header).toBe('11000.00');
    expect(after.lastPoint).toMatchObject({ date: TODAY, net: '11000.00' });
    expect(after.change?.abs).toBe('2000');
    expect(after.change?.pct).toBeCloseTo(22.22, 2);
    // And it says since when: three days of history under a window of a month, so the
    // pill names the day it measures the 2 000 EUR from rather than claiming the month.
    expect(after.change?.from).toBe('2026-07-29');
    // The point of the day is corrected, never filed twice.
    expect(after.points).toBe(before.points);
  });

  it('answers the row with the new quote, exactly as it did before', async () => {
    const db = world();
    const { positions } = stack(db, () => Promise.resolve({ price: 110, currency: 'EUR' }));

    const res = await runWithLocale('en', () => positions.refresh(user, 'hold-etf'));

    expect(res).toMatchObject({ price: 110, priceDate: TODAY, quoteCurrency: null });
  });

  it('takes no point on a line no source can price', async () => {
    const db = world();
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
    const db = world();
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
    const db = world();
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
    expect(after.lastPoint).toMatchObject({ date: TODAY, net: '9000.00' });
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
  function restoringController(db: FakePrisma) {
    const prisma = db.client();
    const valuation = new ValuationService(prisma);
    const snapshots = new SnapshotsService(
      prisma,
      valuation,
      { getCryptoPricesEur: vi.fn() } as never,
      { getHistory: vi.fn() } as never,
    );
    const dataIo = {
      import: vi.fn(async () => {
        db.seed('account', [
          {
            id: 'acc-restored',
            userId: ALICE,
            name: 'Livret A',
            type: 'savings',
            costBasis: null,
            archivedAt: null,
          },
        ]);
        db.seed('manualBalance', [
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
    );
    return {
      controller,
      dashboard: new DashboardService(valuation, prisma, { curveOfCategories: vi.fn() } as never),
    };
  }

  it('leaves a restored wealth with a point instead of an empty curve', async () => {
    const db = new FakePrisma();
    db.seed('user', [{ id: ALICE, email: 'alice@example.test', role: 'user' }]);
    const { controller, dashboard } = restoringController(db);

    expect((await screen(dashboard)).points).toBe(0);

    await controller.import(user, {} as never);

    // A `personal` file carries no history by construction, so without this the reader
    // read a correct 400 000 EUR over an empty chart until the nightly job ran.
    const after = await screen(dashboard);
    expect(after.header).toBe('400000.00');
    expect(after.lastPoint).toMatchObject({ date: TODAY, net: '400000.00' });
  });
});

/**
 * The rule itself, held over the sources rather than over one route.
 *
 * Two inventories, because a door can escape the rule in two ways. The first walks every
 * file that writes one of the tables a point is computed from, so a service added
 * tomorrow that writes prices or balances from somewhere new cannot arrive unnoticed. The
 * second walks the write routes of the controllers those files sit behind and asks each
 * one whether it takes a point; a route that does not has to say here why not, which is
 * how `PATCH /accounts/:id` stays out of it honestly rather than by nobody looking.
 */
const API_SRC = join(__dirname, '..');

/** The tables `ValuationService.computeForUser` reads, which is what a stored point is. */
const VALUATION_TABLES = ['account', 'holding', 'manualBalance', 'priceHistory', 'trade', 'asset'];

/** Every file that writes one of them, and what takes the point behind it. */
const WRITERS: Record<string, string> = {
  'accounts/accounts.service.ts': 'the ten write routes of accounts.controller.ts, each of them',
  'accounts/snapshots.service.ts': 'the backfill itself: it stores prices and rebuilds the points',
  'data-io/data-io.service.ts': 'POST /data/import, on the way out',
  'data-io/wipe.service.ts': 'nothing to take: the erasure takes the stored history away too',
  'demo/demo-seed.service.ts': 'the seed writes the demo history itself, and it is frozen',
  'positions/lots.service.ts': 'the three lot routes, which rewrite the past as well',
  'positions/positions.service.ts': 'nothing to take: it caches an ETF composition, not a figure',
  'positions/quote-refresh.service.ts': 'POST /positions/:id/refresh, once a quote came back',
};

/** Write routes that take no point, and why each one is right not to. */
const EXEMPT: Record<string, string> = {
  'accounts.controller.ts patch': 'no field of PatchAccountDto moves the value of an account',
  'data-io.controller.ts exportWithPassphrase': 'an export reads; the POST is for the passphrase',
  'data-io.controller.ts wipeFinancial': 'the erasure takes the stored history with the rest',
};

function sources(dir: string, prefix = ''): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'generated') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(full, `${prefix}${entry.name}/`));
    else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.'))
      out.push({ path: `${prefix}${entry.name}`, text: readFileSync(full, 'utf8') });
  }
  return out;
}

describe('a write that moves the figure takes a point', () => {
  it('has a named point-taker for every file that writes the tables a point is made of', () => {
    const write = new RegExp(
      `\\.(${VALUATION_TABLES.join('|')})\\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\\(`,
    );
    const found = sources(API_SRC)
      .filter((f) => write.test(f.text))
      .map((f) => f.path)
      .sort();
    expect(found).toEqual(Object.keys(WRITERS).sort());
  });

  it.each([
    'accounts/accounts.controller.ts',
    'positions/positions.controller.ts',
    'data-io/data-io.controller.ts',
  ])('%s: every write route takes a point or says why it does not', (file) => {
    const text = readFileSync(join(API_SRC, file), 'utf8');
    const name = file.split('/')[1]!;
    const silent: string[] = [];
    for (const chunk of text.split(/\n {2}@(?=Get|Post|Patch|Delete|Put)/).slice(1)) {
      if (!/^(Post|Patch|Delete|Put)\(/.test(chunk)) continue;
      const route = /\n {2}(?:async )?(\w+)\(/.exec(chunk)?.[1];
      expect(route, `no method found under a route decorator of ${file}`).toBeTruthy();
      if (chunk.includes('this.snapshots.')) continue;
      silent.push(`${name} ${route}`);
    }
    expect(silent.filter((r) => !(r in EXEMPT))).toEqual([]);
  });
});
