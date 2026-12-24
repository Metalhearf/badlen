import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { clearSourceRefusals } from '../integrations/http';
import { PriceService } from '../integrations/price.service';
import { SnapshotsService } from './snapshots.service';

/**
 * A portfolio wider than what a keyless source answers in a minute.
 *
 * CoinGecko has no endpoint that charts several coins at once, so the backfill asks for
 * one coin per request, and keyless it is refused from the sixth request of a minute
 * until that minute is out (measured on 27 September 2026, and the rule
 * `integrations/rate-limit.test.ts` runs on). The walk below finishes in seconds, so
 * every coin after the fifth used to meet the same refusal and keep no price history at
 * all: a curve short by one line, drawn with no more than the mark every incomplete
 * point already carries.
 *
 * Binance covers four coins and is asked first, which is why the six here are six the
 * `BINANCE_EUR` table does not name.
 */

const WINDOW_MS = 60_000;
const CALLS_PER_WINDOW = 5;
const COINS = ['cardano', 'polkadot', 'chainlink', 'dogecoin', 'stellar', 'monero'];

function fakeCoinGecko() {
  let windowStart: number | null = null;
  let used = 0;
  return vi.fn(async () => {
    const now = Date.now();
    if (windowStart === null || now - windowStart >= WINDOW_MS) {
      windowStart = now;
      used = 0;
    }
    if (used >= CALLS_PER_WINDOW) {
      const left = Math.ceil((windowStart + WINDOW_MS - now) / 1000);
      return {
        ok: false,
        status: 429,
        headers: { get: (name: string) => (name === 'retry-after' ? String(left) : null) },
        json: async () => ({}),
      };
    }
    used++;
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ prices: [[Date.UTC(2026, 0, 1), 2]] }),
    };
  });
}

const USERS = [
  { id: 'u1', email: 'u1@example.test', username: 'u1', passwordHash: 'x', isDemo: false },
  { id: 'u2', email: 'u2@example.test', username: 'u2', passwordHash: 'x', isDemo: false },
];

async function portfolio() {
  const db = await emptyDatabase();
  await db.seed('User', [USERS[0]!]);
  await db.seed('Account', [{ id: 'a1', userId: 'u1', name: 'Wallet', type: 'crypto_wallet' }]);
  await db.seed(
    'Asset',
    COINS.map((coin, i) => ({
      id: `as${i}`,
      userId: 'u1',
      kind: 'crypto',
      coingeckoId: coin,
      ticker: null,
      name: coin,
    })),
  );
  await db.seed(
    'Holding',
    COINS.map((_, i) => ({
      id: `h${i}`,
      accountId: 'a1',
      assetId: `as${i}`,
      quantity: '1',
      entryDate: null,
      worthlessAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    })),
  );
  return db;
}

function serviceOn(db: TestDatabase) {
  const keyless = { get: () => undefined } as unknown as ConfigService<never, true>;
  return new SnapshotsService(
    db.db,
    null as never,
    new PriceService(keyless as never),
    null as never,
  );
}

/** Coins that came back with at least one stored price. */
async function pricedCoins(db: TestDatabase): Promise<number> {
  const rows = await db.db.orm.public.PriceHistory.select('assetId').all();
  return new Set(rows.map((row) => row.assetId)).size;
}

beforeEach(() => {
  clearSourceRefusals();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearSourceRefusals();
});

describe('The nightly backfill against a source that refuses by the minute', () => {
  it('brings back every coin when it is allowed to wait the refusal out', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const db = await portfolio();
    const pending = serviceOn(db).backfillForUser('u1', { retryBudgetMs: 5 * WINDOW_MS });
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    const report = await pending;

    expect(await pricedCoins(db)).toBe(COINS.length);
    expect(report.unavailable).toEqual([]);
  });

  it('names the source and loses the rest of the walk when it may not wait', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const db = await portfolio();
    const report = await serviceOn(db).backfillForUser('u1');

    expect(await pricedCoins(db)).toBe(CALLS_PER_WINDOW);
    expect(report.unavailable.map((u) => u.source)).toEqual(['CoinGecko']);
  });

  it('stops asking a source that has already said when to come back', async () => {
    const source = fakeCoinGecko();
    vi.stubGlobal('fetch', source);
    await serviceOn(await portfolio()).backfillForUser('u1');

    // Five answers and the one refusal, and nothing sent at it afterwards.
    expect(source.mock.calls.length).toBe(CALLS_PER_WINDOW + 1);
  });
});

describe('The nightly run across readers', () => {
  it('leaves the reader read after a wide portfolio a share of the wait', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const db = await emptyDatabase();
    await db.seed('User', USERS);
    const readers = [
      { id: 'u1', coins: 90 },
      { id: 'u2', coins: 1 },
    ];
    for (const { id, coins } of readers) {
      await db.seed('Account', [
        { id: `a-${id}`, userId: id, name: 'Wallet', type: 'crypto_wallet' },
      ]);
      for (let i = 0; i < coins; i++) {
        await db.seed('Asset', [
          {
            id: `as-${id}-${i}`,
            userId: id,
            kind: 'crypto',
            coingeckoId: `coin-${id}-${i}`,
            name: `coin-${id}-${i}`,
          },
        ]);
        await db.seed('Holding', [
          {
            id: `h-${id}-${i}`,
            accountId: `a-${id}`,
            assetId: `as-${id}-${i}`,
            quantity: '1',
            entryDate: null,
            worthlessAt: null,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ]);
      }
    }
    const service = serviceOn(db);
    vi.spyOn(service, 'runForUser').mockResolvedValue({ recorded: true });
    const pending = service.runForAll();
    await vi.advanceTimersByTimeAsync(60 * WINDOW_MS);
    await pending;

    const lastReader = await db.db.orm.public.PriceHistory.where({ assetId: 'as-u2-0' }).all();
    expect(lastReader).toHaveLength(1);
  });
});
