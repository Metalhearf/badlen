import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { FakePrisma } from '../common/fake-prisma';
import type { PrismaService } from '../prisma/prisma.service';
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

function portfolio() {
  const db = new FakePrisma();
  db.seed('user', [{ id: 'u1', isDemo: false }]);
  db.seed('account', [{ id: 'a1', userId: 'u1', name: 'Wallet', type: 'crypto_wallet' }]);
  db.seed(
    'asset',
    COINS.map((coin, i) => ({
      id: `as${i}`,
      userId: 'u1',
      kind: 'crypto',
      coingeckoId: coin,
      ticker: null,
      name: coin,
    })),
  );
  db.seed(
    'holding',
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

function serviceOn(db: FakePrisma) {
  const keyless = { get: () => undefined } as unknown as ConfigService<never, true>;
  return new SnapshotsService(
    db.client() as PrismaService,
    null as never,
    new PriceService(keyless as never),
    null as never,
  );
}

/** Coins that came back with at least one stored price. */
function pricedCoins(db: FakePrisma): number {
  return new Set(db.rows('priceHistory').map((row) => row.assetId)).size;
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
    const db = portfolio();
    const pending = serviceOn(db).backfillForUser('u1', { retryBudgetMs: 5 * WINDOW_MS });
    await vi.advanceTimersByTimeAsync(WINDOW_MS);
    const report = await pending;

    expect(pricedCoins(db)).toBe(COINS.length);
    expect(report.unavailable).toEqual([]);
  });

  it('names the source and loses the rest of the walk when it may not wait', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const db = portfolio();
    const report = await serviceOn(db).backfillForUser('u1');

    expect(pricedCoins(db)).toBe(CALLS_PER_WINDOW);
    expect(report.unavailable.map((u) => u.source)).toEqual(['CoinGecko']);
  });

  it('stops asking a source that has already said when to come back', async () => {
    const source = fakeCoinGecko();
    vi.stubGlobal('fetch', source);
    await serviceOn(portfolio()).backfillForUser('u1');

    // Five answers and the one refusal, and nothing sent at it afterwards.
    expect(source.mock.calls.length).toBe(CALLS_PER_WINDOW + 1);
  });
});

describe('The nightly run across readers', () => {
  it('leaves the reader read after a wide portfolio a share of the wait', async () => {
    vi.stubGlobal('fetch', fakeCoinGecko());
    const db = new FakePrisma();
    db.seed('user', [
      { id: 'u1', isDemo: false },
      { id: 'u2', isDemo: false },
    ]);
    const readers = [
      { id: 'u1', coins: 90 },
      { id: 'u2', coins: 1 },
    ];
    for (const { id, coins } of readers) {
      db.seed('account', [{ id: `a-${id}`, userId: id, name: 'Wallet', type: 'crypto_wallet' }]);
      for (let i = 0; i < coins; i++) {
        db.seed('asset', [
          { id: `as-${id}-${i}`, userId: id, kind: 'crypto', coingeckoId: `coin-${id}-${i}` },
        ]);
        db.seed('holding', [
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

    const lastReader = db.rows('priceHistory').filter((row) => row.assetId === 'as-u2-0');
    expect(lastReader).toHaveLength(1);
  });
});
