import { describe, it, expect, vi, afterEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { ValuationService } from './valuation.service';
import { PositionsService } from '../positions/positions.service';
import { EtfPriceService } from '../integrations/etf-price.service';
import { PriceService } from '../integrations/price.service';
import { OpenFigiService } from '../integrations/openfigi.service';
import { emptyDatabase } from '../common/test-db';
import { VALUATION_CURRENCY } from '../common/valuation-currency';
import { readSource, sources } from '../common/sources';

/**
 * The line quoted somewhere else.
 *
 * Nothing in this build converts money: there is no exchange-rate source, and every
 * reader of `PriceHistory` asks for rows in one currency. So a security Yahoo quotes
 * in dollars, in pence or in francs gets its quote fetched, stored correctly, and
 * then read by nobody. The line is worth nothing in every total, forever, and until
 * now nothing anywhere said why.
 *
 * Three facts were wrong about it, and this file holds all three:
 *
 *  - `Asset.currency` was written `EUR` by all three creation paths and read by
 *    nobody, so the one column that could have named a dollar line said euro;
 *  - the refresh counted such a line as refreshed, telling the reader the exact
 *    opposite of the blank they were about to see;
 *  - the valuation reported it as "no price", which is what a source outage looks
 *    like too, and which invites a retry that can never work.
 *
 * The last part is the guard: every source file that reads or writes a price row has
 * to state what it does about the currency, so the next reader cannot quietly filter
 * on a hard-coded string again.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A Yahoo chart answer quoting a symbol at a price in a given currency. */
function quotesIn(currency: string, price = 200) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ chart: { result: [{ meta: { regularMarketPrice: price, currency } }] } }),
  });
}

const noKeys = { get: async () => null };

/** A reader with one investment account, over the test database and a stubbed Yahoo. */
async function reader() {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: 'u1', email: 'a@b.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [
    { id: 'acc', userId: 'u1', name: 'CTO', type: 'cto', currency: 'EUR' },
  ]);
  const composition = { fetchExpenseRatio: async () => null, fetch: async () => null };
  const service = new AccountsService(
    db.db,
    { decrypt: (v: string) => v } as never,
    undefined as never,
    undefined as never,
    new PriceService(noKeys as never),
    new OpenFigiService(noKeys as never),
    new EtfPriceService(),
    composition as never,
  );
  const asset = async (id: string) =>
    (await db.db.orm.public.Asset.where({ id }).select('currency').first())!;
  return { db, service, asset };
}

/** A line of ten shares, quoted in `currency`, on the account `accountId`. */
function holdingOf(assetId: string, currency: string, quantity = '10') {
  return { assetId, currency, quantity };
}

/** The reader's CTO accounts, holding those lines, and the price rows stored for them. */
async function holdingsWorld(
  accounts: { id: string; holdings: ReturnType<typeof holdingOf>[] }[],
  prices: Record<string, unknown>[],
) {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: 'u1', email: 'a@b.test', username: 'a', passwordHash: 'x' }]);
  await db.seed(
    'Account',
    accounts.map((a) => ({
      id: a.id,
      userId: 'u1',
      name: a.id === 'acc' ? 'CTO' : a.id,
      type: 'cto',
      createdAt: new Date('2021-01-01'),
    })),
  );
  const lines = accounts.flatMap((a) => a.holdings.map((h) => ({ ...h, accountId: a.id })));
  await db.seed(
    'Asset',
    lines.map((h) => ({
      id: h.assetId,
      userId: 'u1',
      kind: 'stock',
      name: h.assetId,
      ticker: h.assetId,
      currency: h.currency,
    })),
  );
  await db.seed(
    'Holding',
    lines.map((h) => ({
      id: `h-${h.assetId}`,
      accountId: h.accountId,
      assetId: h.assetId,
      quantity: h.quantity,
      costBasis: '1000',
    })),
  );
  await db.seed('PriceHistory', prices);
  return db;
}

const accountOf = (id: string, holdings: ReturnType<typeof holdingOf>[]) => ({ id, holdings });

describe('the quote currency is recorded on the security, not assumed', () => {
  it('a security quoted in dollars is filed under USD from its first quote', async () => {
    const { db, service, asset } = await reader();
    await db.seed('Asset', [
      { id: 'a1', userId: 'u1', kind: 'stock', ticker: 'FRUI', name: 'Fruitier', currency: 'EUR' },
    ]);
    await db.seed('Holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn('USD'));

    await service.refresh('u1', 'acc');

    // The quote is stored, and stored honestly: in the currency it came in.
    const [row] = await db.db.orm.public.PriceHistory.where({ assetId: 'a1' }).all();
    expect(row!.currency).toBe('USD');
    // And the asset now says so, which is what every read surface goes on.
    expect((await asset('a1')).currency).toBe('USD');
  });

  it('a security quoted in euros writes no currency at all', async () => {
    const { db, service, asset } = await reader();
    await db.seed('Asset', [
      {
        id: 'a1',
        userId: 'u1',
        kind: 'stock',
        ticker: 'LUMI.PA',
        name: 'Maison Lumière',
        currency: 'EUR',
      },
    ]);
    await db.seed('Holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn(VALUATION_CURRENCY));

    await service.refresh('u1', 'acc');
    expect((await asset('a1')).currency).toBe(VALUATION_CURRENCY);
  });

  it('a quote in pence stays in pence: no case normalisation', async () => {
    // London quotes in GBp, which is hundredths of a pound. Upper-casing it would
    // make the label say pounds about a figure that is pence.
    const { db, service, asset } = await reader();
    await db.seed('Asset', [
      { id: 'a1', userId: 'u1', kind: 'stock', ticker: 'BSSL.L', name: 'S&P', currency: 'EUR' },
    ]);
    await db.seed('Holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn('GBp'));

    await service.refresh('u1', 'acc');
    expect((await asset('a1')).currency).toBe('GBp');
  });
});

describe('a refresh does not count a line that will stay empty as refreshed', () => {
  it('a foreign quote has its own count, never that of the refreshed lines', async () => {
    const { db, service } = await reader();
    await db.seed('Asset', [
      { id: 'a1', userId: 'u1', kind: 'stock', ticker: 'FRUI', name: 'Fruitier', currency: 'EUR' },
    ]);
    await db.seed('Holding', [{ id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '10' }]);
    vi.stubGlobal('fetch', quotesIn('USD'));

    expect(await service.refresh('u1', 'acc')).toEqual({
      refreshed: 0,
      unpriced: 0,
      foreignCurrency: 1,
    });
  });

  it('the three outcomes coexist on one account', async () => {
    const { db, service } = await reader();
    await db.seed('Asset', [
      {
        id: 'a1',
        userId: 'u1',
        kind: 'stock',
        ticker: 'LUMI.PA',
        name: 'Maison Lumière',
        currency: 'EUR',
      },
      { id: 'a2', userId: 'u1', kind: 'stock', ticker: 'FRUI', name: 'Fruitier', currency: 'EUR' },
      { id: 'a3', userId: 'u1', kind: 'stock', ticker: 'ZZZZ', name: 'Rien', currency: 'EUR' },
    ]);
    await db.seed('Holding', [
      { id: 'h1', accountId: 'acc', assetId: 'a1', quantity: '1' },
      { id: 'h2', accountId: 'acc', assetId: 'a2', quantity: '1' },
      { id: 'h3', accountId: 'acc', assetId: 'a3', quantity: '1' },
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const meta = url.includes('LUMI.PA')
          ? { regularMarketPrice: 700, currency: 'EUR' }
          : url.includes('FRUI')
            ? { regularMarketPrice: 200, currency: 'USD' }
            : null;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ chart: { result: meta ? [{ meta }] : [] } }),
        });
      }),
    );

    expect(await service.refresh('u1', 'acc')).toEqual({
      refreshed: 1,
      unpriced: 1,
      foreignCurrency: 1,
    });
  });
});

describe('the valuation says why the line is missing, and not only that it is', () => {
  async function valuation(
    accounts: Parameters<typeof holdingsWorld>[0],
    prices: Record<string, unknown>[],
  ) {
    // No lot on any of these lines: the stated quantity stands, and what is under
    // test is the currency of the price rather than the quantity.
    const db = await holdingsWorld(accounts, prices);
    return new ValuationService(db.db).computeForUser('u1');
  }

  it('a line quoted in dollars is never valued, and its currency is named', async () => {
    // The stored row is a real, correct, recent quote. It is simply in a currency
    // no total can read, which is the whole point.
    const res = await valuation(
      [accountOf('acc', [holdingOf('a1', 'USD')])],
      [{ assetId: 'a1', date: new Date('2026-07-30'), price: '200', currency: 'USD' }],
    );
    expect(res.accounts[0]!.valueEur).toBe('0.00');
    expect(res.accounts[0]!.unpricedHoldings).toBe(1);
    expect(res.accounts[0]!.foreignCurrency).toEqual(['USD']);
    expect(res.pricing.foreignCurrency).toEqual(['USD']);
  });

  it('a line with no quote at all is not accused of a currency', async () => {
    const res = await valuation([accountOf('acc', [holdingOf('a1', VALUATION_CURRENCY)])], []);
    expect(res.accounts[0]!.unpricedHoldings).toBe(1);
    expect(res.accounts[0]!.foreignCurrency).toEqual([]);
    expect(res.pricing.foreignCurrency).toEqual([]);
  });

  it('the total names each currency once, sorted, across every account', async () => {
    const res = await valuation(
      [
        accountOf('a', [holdingOf('a1', 'USD'), holdingOf('a2', 'USD')]),
        accountOf('b', [holdingOf('a3', 'GBp'), holdingOf('a4', VALUATION_CURRENCY)]),
      ],
      [],
    );
    expect(res.pricing.unpricedHoldings).toBe(4);
    expect(res.pricing.foreignCurrency).toEqual(['GBp', 'USD']);
  });

  it('a line quoted elsewhere that still carries a euro quote is valued', async () => {
    // A line whose asset moved to a foreign quote yesterday still has euro history.
    // Blaming the currency for a hole that is not there would be a second wrong
    // sentence, so the list only ever names lines actually missing from the total.
    const res = await valuation(
      [accountOf('acc', [holdingOf('a1', 'USD', '2')])],
      [
        {
          assetId: 'a1',
          date: new Date('2026-07-30'),
          price: '100',
          currency: VALUATION_CURRENCY,
        },
      ],
    );
    expect(res.accounts[0]!.valueEur).toBe('200.00');
    expect(res.pricing.foreignCurrency).toEqual([]);
  });
});

describe('the positions page carries the reason row by row', () => {
  async function positions(
    holdings: ReturnType<typeof holdingOf>[],
    prices: Record<string, unknown>[],
  ) {
    const db = await holdingsWorld([accountOf('acc', holdings)], prices);
    return new PositionsService(db.db, {} as never).computeForUser('u1');
  }

  const row = (assetId: string, currency: string) => holdingOf(assetId, currency);

  it('the foreign line carries its currency, the silent line carries none', async () => {
    const res = await positions([row('a1', 'USD'), row('a2', VALUATION_CURRENCY)], []);
    const byId = new Map(res.positions.map((p) => [p.id, p]));
    expect(byId.get('h-a1')!.price).toBeNull();
    expect(byId.get('h-a1')!.quoteCurrency).toBe('USD');
    expect(byId.get('h-a2')!.quoteCurrency).toBeNull();
    expect(res.pricing.foreignCurrency).toEqual(['USD']);
  });

  it('a foreign line carrying a euro quote does not count as a hole', async () => {
    // The row keeps saying which currency it is quoted in, because that is a fact
    // about the line; the summary only names the currencies that cost the total a
    // line, so a caveat never appears above a figure that is complete.
    const res = await positions(
      [row('a1', 'USD')],
      [{ assetId: 'a1', price: '100', date: new Date('2026-07-30') }],
    );
    expect(res.positions[0]!.quoteCurrency).toBe('USD');
    expect(res.positions[0]!.value).toBe('1000.00');
    expect(res.pricing.foreignCurrency).toEqual([]);
  });
});

describe('an account in another currency is refused at the door', () => {
  it('refuses the creation naming the currency and the reason', async () => {
    const { service } = await reader();
    const failure = await service
      .create('u1', { name: 'Broker US', type: 'cto', currency: 'USD' } as never)
      .catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(BadRequestException);
    expect(String((failure as Error).message)).toContain('USD');
  });

  it('accepts the valuation currency, whatever the case', async () => {
    const { service } = await reader();
    const created = await service.create('u1', {
      name: 'PEA',
      type: 'pea',
      currency: 'eur',
    } as never);
    expect(created.currency).toBe(VALUATION_CURRENCY);
  });

  it('an account with no currency stays a euro account', async () => {
    const { service } = await reader();
    const created = await service.create('u1', { name: 'PEA', type: 'pea' } as never);
    expect(created.currency).toBe(VALUATION_CURRENCY);
  });
});

/**
 * What one source file does about the currency of a price. Every file that touches
 * `PriceHistory` needs one, so a new reader cannot filter on a hard-coded string and
 * silently drop the same lines all over again.
 */
type Decision =
  /** Reads rows through `VALUATION_CURRENCY`, so a foreign quote is knowingly left out. */
  | 'reads-valuation-currency'
  /** Writes rows in the currency the source stated, never a supposed one. */
  | 'writes-source-currency'
  /** Copies rows across without reading a figure out of them. */
  | 'carried'
  /**
   * Removes rows without looking at the currency at all, which for a deletion is the
   * only right answer: a wipe that narrowed to `VALUATION_CURRENCY` would leave a
   * reader's dollar-quoted series standing after they asked for everything to go.
   */
  | 'deleted-regardless';

interface FileDecision {
  file: string;
  decisions: Decision[];
  why: string;
}

const PRICE_FILES: FileDecision[] = [
  {
    file: 'admin/quotes.service.ts',
    decisions: ['reads-valuation-currency', 'writes-source-currency'],
    why: "the administration lists the age of each security's euro quote, and files a price typed by hand in euros, the one currency it is asked in",
  },
  {
    file: 'accounts/accounts.service.ts',
    decisions: ['writes-source-currency'],
    why: 'the daily quote funnel: stores what Yahoo or CoinGecko stated and files it on the asset',
  },
  {
    file: 'accounts/snapshots.service.ts',
    decisions: ['reads-valuation-currency', 'writes-source-currency'],
    why: 'backfills history in the currency the history stated, and reconstructs from euro rows only',
  },
  {
    file: 'accounts/counted-cost.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the one read of "does this line have a price", which every account total, the pricing block naming the currencies it had to leave out and the money-in of /performance all ask through: a line quoted in dollars is an unpriced line to all three, and it became one rule so the last of them could stop counting a cost against a value it had dropped',
  },
  {
    file: 'positions/positions.service.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the per-line table and its sparkline, each row carrying the currency it is quoted in',
  },
  {
    file: 'positions/quote-refresh.service.ts',
    decisions: ['writes-source-currency', 'reads-valuation-currency'],
    why: 'the hand-made refresh of one line: files the quote in the currency it came in, then reads back the euro row the row will show, so a dollar close is stored and not passed off as a new value',
  },
  {
    file: 'accounts/account-performance.service.ts',
    decisions: ['reads-valuation-currency'],
    why: "one account's own curve, valued from the stored quotes of the securities it holds: it reads the euro rows only, exactly as the rebuilt net-worth history does, because a curve that added a dollar close to a euro one would draw a number in no currency at all",
  },
  {
    file: 'movements/movements.service.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the month-by-month movement list reads back the last euro price of each security a purchase named, so a line quoted elsewhere shows no performance rather than one this build has no rate to compute',
  },
  {
    file: 'api-keys/public-api.controller.ts',
    decisions: ['reads-valuation-currency'],
    why: 'the price series a program reads over /v1, in the one currency the rest of /v1 reports',
  },
  {
    file: 'data-io/data-io.service.ts',
    decisions: ['carried'],
    why: 'export and restore copy each row with its own currency, so a foreign series survives intact',
  },
  {
    file: 'demo/demo-seed.service.ts',
    decisions: ['writes-source-currency'],
    why: 'the frozen sample history, written in euros because that is what the sample is quoted in',
  },
  {
    file: 'data-io/wipe.service.ts',
    decisions: ['deleted-regardless'],
    why: 'the financial erasure counts the rows it is about to take and lets them go with their asset, naming no currency: filtering on one here would leave a foreign series behind after a reader asked for everything to go',
  },
];

/** Source files (tests excluded) that touch stored price rows. */
function filesTouchingPrices(): string[] {
  return sources()
    .filter(({ text }) => /\.PriceHistory\s*\.|"PriceHistory"/.test(text))
    .map(({ file }) => file);
}

describe('every file touching a quote has answered for its currency', () => {
  it('really finds the files it claims to watch', () => {
    // A scanner that matches nothing passes every assertion below in silence.
    expect(filesTouchingPrices().length).toBeGreaterThanOrEqual(5);
  });

  it('has one decision per file', () => {
    expect(filesTouchingPrices()).toEqual(PRICE_FILES.map((f) => f.file).sort());
  });

  it('gives a reason with each decision', () => {
    for (const f of PRICE_FILES) {
      expect(f.decisions.length, f.file).toBeGreaterThan(0);
      expect(f.why.length, f.file).toBeGreaterThan(20);
    }
  });

  it('no reader filters on a hard-coded currency', () => {
    // The drift this whole file exists to stop: five readers each carried their own
    // `currency: 'EUR'`, so the rule they all obeyed was written nowhere and named
    // nothing. A sixth would have been added the same way.
    const offenders = PRICE_FILES.filter((f) => f.decisions.includes('reads-valuation-currency'))
      .filter((f) => /currency:\s*'[A-Za-z]{3}'/.test(readSource(f.file)))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  /**
   * The mirror of the test above, for the one decision where naming a currency would be
   * the defect rather than the fix: an erasure has to take the dollar rows too.
   */
  it('the erasure names no currency, or it would leave a series behind', () => {
    for (const f of PRICE_FILES.filter((x) => x.decisions.includes('deleted-regardless')))
      expect(readSource(f.file), f.file).not.toMatch(/currency/);
  });
});
