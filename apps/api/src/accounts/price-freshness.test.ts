import { describe, it, expect, vi } from 'vitest';
import { ValuationService } from './valuation.service';
import { DashboardService } from './dashboard.service';
import { PositionsService } from '../positions/positions.service';
import { FeesService } from '../fees/fees.service';
import { emptyDatabase } from '../common/test-db';
import { overWindow } from './period-param';

/** `build` reaches the performance service only under a category filter, and none of these reads sends one. */
const unusedPerformance = null as never;

/**
 * The second half of "what happens when the three external sources fall over":
 * once a source is down, no price is written (proven in integrations/outage.test.ts)
 * and the reader is left with the last one we have, or with none at all. These
 * tests hold the two promises that follow from that:
 *
 *  - a line we cannot value is never quietly worth zero. Zero is a real amount
 *    a real holding can be worth, so a total that swallowed an unpriced line
 *    would be indistinguishable from a correct one;
 *  - a total is never presented as fresher than the oldest price it rests on.
 *
 * Everything below is measured against dates chosen by the test, never "now",
 * so the age that gets reported is an assertion and not a coincidence.
 */

const USER = 'u1';

interface LineSeed {
  id?: string;
  assetId: string;
  quantity: string;
  costBasis: string | null;
  kind: string;
  name?: string;
  ticker?: string;
}

interface AccountSeed {
  id: string;
  name: string;
  type: string;
  costBasis: string | null;
  createdAt: Date;
  holdings: LineSeed[];
  manualBalances: { balance: string; date: Date }[];
}

type PriceSeed = {
  assetId: string;
  price: string;
  date: Date;
};

/**
 * The reader's accounts, their lines and the quotes on file. No dated lot anywhere in this
 * file: every line below is held in the quantity that was stated, which is the state the
 * cases here are about.
 */
async function book(accounts: AccountSeed[], prices: PriceSeed[]) {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: USER, email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
  const assets = new Set<string>();
  for (const { holdings, manualBalances, ...row } of accounts) {
    await seed('Account', [{ ...row, userId: USER }]);
    for (const { assetId, kind, name, ticker, ...line } of holdings) {
      if (!assets.has(assetId)) {
        assets.add(assetId);
        await seed('Asset', [
          { id: assetId, userId: USER, kind, name: name ?? assetId, ticker: ticker ?? null },
        ]);
      }
      await seed('Holding', [{ ...line, accountId: row.id, assetId }]);
    }
    await seed(
      'ManualBalance',
      manualBalances.map((b) => ({ ...b, accountId: row.id })),
    );
  }
  await seed('PriceHistory', prices);
  return db;
}

async function valuationService(accounts: AccountSeed[], prices: PriceSeed[]) {
  return new ValuationService(await book(accounts, prices));
}

function account(over: Partial<AccountSeed>): AccountSeed {
  return {
    id: 'acc',
    name: 'PEA',
    type: 'pea',
    costBasis: null,
    createdAt: new Date('2021-01-01'),
    holdings: [],
    manualBalances: [],
    ...over,
  };
}

const holding = (assetId: string, quantity: string, costBasis: string | null = null) => ({
  assetId,
  quantity,
  costBasis,
  kind: 'etf',
});

const priceRow = (assetId: string, price: string, date: string) => ({
  assetId,
  price,
  date: new Date(`${date}T00:00:00.000Z`),
});

describe('ValuationService: an unpriced line is declared, never a silent zero', () => {
  it('counts the unpriced line instead of melting it into the total', async () => {
    const svc = await valuationService(
      [account({ holdings: [holding('a-etf', '10'), holding('a-dead', '4')] })],
      [priceRow('a-etf', '150', '2026-07-20')],
    );
    const res = await svc.computeForUser('u1');
    const acc = res.accounts[0]!;

    // The value is what we can actually value: 10 x 150. The four unvalued units
    // are not added, and their absence is stated rather than left to be guessed.
    expect(acc.valueEur).toBe('1500.00');
    expect(acc.unpricedHoldings).toBe(1);
    expect(acc.pricedHoldings).toBe(1);
    expect(res.pricing).toEqual({
      pricedHoldings: 1,
      unpricedHoldings: 1,
      worthlessHoldings: 0,
      asOf: '2026-07-20',
      asOfByKind: { etf: '2026-07-20' },
      foreignCurrency: [],
    });
  });

  it('tells an unpriced line from a line that really is worth zero', async () => {
    const worthless = await valuationService(
      [account({ holdings: [holding('a-etf', '10')] })],
      [priceRow('a-etf', '0.0000001', '2026-07-20')],
    );
    // A price so small it rounds to 0,00 EUR is still a price: nothing to report.
    expect((await worthless.computeForUser('u1')).pricing.unpricedHoldings).toBe(0);

    const unpriced = await valuationService([account({ holdings: [holding('a-etf', '10')] })], []);
    // No price at all rounds to the same 0,00 EUR and must not read the same.
    expect((await unpriced.computeForUser('u1')).pricing.unpricedHoldings).toBe(1);
  });

  it('with no quote at all the total is zero but every line is declared', async () => {
    const svc = await valuationService(
      [account({ holdings: [holding('a-etf', '10'), holding('a-btc', '2')] })],
      [],
    );
    const res = await svc.computeForUser('u1');
    expect(res.netWorth.net).toBe('0.00');
    expect(res.pricing).toEqual({
      pricedHoldings: 0,
      unpricedHoldings: 2,
      worthlessHoldings: 0,
      asOf: null,
      asOfByKind: {},
      foreignCurrency: [],
    });
  });

  it('an account with a stated balance declares nothing: it depends on no source', async () => {
    const svc = await valuationService(
      [
        account({
          type: 'savings',
          manualBalances: [{ balance: '24979.12', date: new Date('2026-07-01') }],
        }),
      ],
      [],
    );
    const res = await svc.computeForUser('u1');
    expect(res.accounts[0]!.priceAsOf).toBeNull();
    expect(res.pricing).toEqual({
      pricedHoldings: 0,
      unpricedHoldings: 0,
      worthlessHoldings: 0,
      asOf: null,
      asOfByKind: {},
      foreignCurrency: [],
    });
  });
});

/**
 * The same fake crash the positions page was cured of, one level up. An unpriced
 * line weighs zero in its account's value; if its cost basis is still counted
 * against that zero, the account announces a loss of the whole amount, and that
 * loss is summed into the unrealised-gain figure the dashboard shows. A missing
 * price must subtract from what a total says about itself, never invent a figure.
 */
describe('ValuationService: an unpriced line invents no loss', () => {
  it("does not set a line's cost basis against the zero it weighs", async () => {
    const svc = await valuationService(
      [
        account({
          holdings: [holding('a-etf', '10', '1200'), holding('a-dead', '4', '800')],
        }),
      ],
      [priceRow('a-etf', '150', '2026-07-20')],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;

    // 1500 valued against the 1200 that line cost: +300. Counting the 800 of the
    // line we cannot value would have answered -500, a loss nobody made.
    expect(acc.valueEur).toBe('1500.00');
    expect(acc.gainAbs).toBe('300.00');
    expect(acc.gainPct).toBeCloseTo(25, 6);
    expect(acc.unpricedHoldings).toBe(1);
  });

  it('with no priced line at all there is no gain to announce', async () => {
    const svc = await valuationService(
      [account({ holdings: [holding('a-dead', '4', '800')] })],
      [],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;

    expect(acc.valueEur).toBe('0.00');
    expect(acc.gainAbs).toBeNull();
    expect(acc.gainPct).toBeNull();
  });

  it('a cost basis carried by the account falls silent as soon as one line is missing', async () => {
    // An account-level cost basis covers every line at once and cannot be split,
    // so it stops being comparable the moment one line is missing from the value.
    const complete = await valuationService(
      [account({ costBasis: '1200', holdings: [holding('a-etf', '10')] })],
      [priceRow('a-etf', '150', '2026-07-20')],
    );
    expect((await complete.computeForUser('u1')).accounts[0]!.gainAbs).toBe('300.00');

    const incomplete = await valuationService(
      [
        account({
          costBasis: '1200',
          holdings: [holding('a-etf', '10'), holding('a-dead', '4')],
        }),
      ],
      [priceRow('a-etf', '150', '2026-07-20')],
    );
    expect((await incomplete.computeForUser('u1')).accounts[0]!.gainAbs).toBeNull();
  });

  it('nothing changes for an account whose every line is priced', async () => {
    const svc = await valuationService(
      [account({ holdings: [holding('a-etf', '10', '1200'), holding('a-btc', '2', '400')] })],
      [priceRow('a-etf', '150', '2026-07-20'), priceRow('a-btc', '300', '2026-07-20')],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('2100.00');
    expect(acc.gainAbs).toBe('500.00');
  });
});

describe('ValuationService: the age reported is the oldest price, not the newest', () => {
  it('an account carries the date of its oldest quote', async () => {
    const svc = await valuationService(
      [account({ holdings: [holding('a-fresh', '1'), holding('a-stuck', '1')] })],
      [priceRow('a-fresh', '100', '2026-07-30'), priceRow('a-stuck', '100', '2026-03-02')],
    );
    const res = await svc.computeForUser('u1');
    // Reporting 2026-07-30 would say the account is current when half of it is
    // four months old. The total is as old as its least current input.
    expect(res.accounts[0]!.priceAsOf).toBe('2026-03-02');
  });

  it('keeps only the quote actually used, not the history', async () => {
    const svc = await valuationService(
      [account({ holdings: [holding('a-etf', '10')] })],
      // An older quote of the same line is on file too, and values nothing.
      [priceRow('a-etf', '150', '2026-07-20'), priceRow('a-etf', '140', '2019-01-01')],
    );
    const res = await svc.computeForUser('u1');
    expect(res.accounts[0]!.valueEur).toBe('1500.00');
    expect(res.accounts[0]!.priceAsOf).toBe('2026-07-20');
  });

  it('the portfolio total carries the oldest date of every account', async () => {
    const svc = await valuationService(
      [
        account({ id: 'a1', holdings: [holding('a-fresh', '1')] }),
        account({ id: 'a2', holdings: [holding('a-stuck', '1')] }),
      ],
      [priceRow('a-fresh', '100', '2026-07-30'), priceRow('a-stuck', '100', '2025-11-04')],
    );
    const res = await svc.computeForUser('u1');
    expect(res.pricing.asOf).toBe('2025-11-04');
    expect(res.pricing.pricedHoldings).toBe(2);
  });
});

/**
 * The breakdown that lets the reader's side hold each kind to its own cadence.
 * The API still judges nothing: it reports one date per kind and stops there.
 */
describe('ValuationService: the oldest date is also reported per asset kind', () => {
  const kindHolding = (assetId: string, kind: string) => ({
    assetId,
    quantity: '1',
    costBasis: null,
    kind,
  });

  it("separates the fund's date from the crypto's inside one account", async () => {
    const svc = await valuationService(
      [account({ holdings: [kindHolding('a-etf', 'etf'), kindHolding('a-btc', 'crypto')] })],
      [priceRow('a-etf', '100', '2026-07-28'), priceRow('a-btc', '100', '2026-07-30')],
    );
    const res = await svc.computeForUser('u1');
    // A single date would have said "28 July" and hidden that the coin, which
    // quotes around the clock, stopped two days ago.
    expect(res.accounts[0]!.priceAsOfByKind).toEqual({
      etf: '2026-07-28',
      crypto: '2026-07-30',
    });
    expect(res.accounts[0]!.priceAsOf).toBe('2026-07-28');
  });

  it('declares no asset kind for an account with no priced line', async () => {
    const svc = await valuationService([account({ holdings: [kindHolding('a-etf', 'etf')] })], []);
    const res = await svc.computeForUser('u1');
    expect(res.accounts[0]!.priceAsOfByKind).toEqual({});
  });

  it("rolls each kind's oldest date across every account", async () => {
    const svc = await valuationService(
      [
        account({ id: 'a1', holdings: [kindHolding('a-btc', 'crypto')] }),
        account({
          id: 'a2',
          holdings: [kindHolding('b-btc', 'crypto'), kindHolding('b-etf', 'etf')],
        }),
      ],
      [
        priceRow('a-btc', '100', '2026-07-31'),
        // The same kind, left behind in the second account: it must not be covered
        // up by the copy refreshed this morning in the first.
        priceRow('b-btc', '100', '2026-07-24'),
        priceRow('b-etf', '100', '2026-07-30'),
      ],
    );
    const res = await svc.computeForUser('u1');
    expect(res.pricing.asOfByKind).toEqual({ crypto: '2026-07-24', etf: '2026-07-30' });
    // The smallest value of the breakdown is always the flat date, by construction.
    expect(res.pricing.asOf).toBe('2026-07-24');
  });
});

describe('DashboardService: the freshness describes the figure on screen', () => {
  async function dashboard() {
    const { db } = await emptyDatabase();
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '1500.00', liabilities: '0.00', net: '1500.00' },
        allocation: [],
        accounts: [
          {
            id: 'a1',
            type: 'pea',
            assetClass: 'equities',
            valueEur: '1500.00',
            priceAsOf: '2025-11-04',
            priceAsOfByKind: { etf: '2025-11-04' },
            pricedHoldings: 1,
            unpricedHoldings: 1,
            foreignCurrency: [],
          },
          {
            id: 'a2',
            type: 'checking',
            assetClass: 'cash',
            valueEur: '500.00',
            priceAsOf: null,
            priceAsOfByKind: {},
            pricedHoldings: 0,
            unpricedHoldings: 0,
            foreignCurrency: [],
          },
        ],
        pricing: {
          pricedHoldings: 1,
          unpricedHoldings: 1,
          asOf: '2025-11-04',
          asOfByKind: { etf: '2025-11-04' },
          foreignCurrency: [],
        },
      }),
    };
    // Nothing on file: no point of the curve, no lot, no line, no stated balance.
    return new DashboardService(valuation as never, db, unusedPerformance);
  }

  it("with no filter, the freshness is the whole portfolio's", async () => {
    const res = await (await dashboard()).build('u1', overWindow('all'), null);
    expect(res.pricing).toEqual({
      pricedHoldings: 1,
      unpricedHoldings: 1,
      asOf: '2025-11-04',
      asOfByKind: { etf: '2025-11-04' },
      foreignCurrency: [],
    });
  });

  it('filtered to a category with no priced line: nothing left to report', async () => {
    // The current account is shown alone: its 500 EUR rests on no price at all,
    // so carrying the portfolio's stale warning here would be a false alarm.
    const res = await (await dashboard()).build('u1', overWindow('all'), ['courant']);
    expect(res.pricing).toEqual({
      pricedHoldings: 0,
      unpricedHoldings: 0,
      worthlessHoldings: 0,
      asOf: null,
      asOfByKind: {},
      foreignCurrency: [],
    });
  });

  it('filtered to the category concerned: the warning follows', async () => {
    const res = await (await dashboard()).build('u1', overWindow('all'), ['investissement']);
    expect(res.pricing).toEqual({
      pricedHoldings: 1,
      unpricedHoldings: 1,
      worthlessHoldings: 0,
      asOf: '2025-11-04',
      asOfByKind: { etf: '2025-11-04' },
      foreignCurrency: [],
    });
  });
});

describe('PositionsService: a line we cannot value says so', () => {
  /** The lines on one PEA, with no lot: each is held in the quantity stated. */
  async function positions(holdings: LineSeed[], prices: PriceSeed[]) {
    const db = await book([account({ holdings })], prices);
    return { svc: new PositionsService(db, {} as never) };
  }

  const line = (id: string, assetId: string, costBasis: string | null): LineSeed => ({
    id,
    assetId,
    quantity: '10',
    costBasis,
    kind: 'etf',
    name: id,
    ticker: id,
  });

  it('serves a null quote and a null value, never zeros', async () => {
    const { svc } = await positions(
      [line('h-ok', 'a-etf', '1000'), line('h-mute', 'a-dead', '1000')],
      [priceRow('a-etf', '150', '2026-07-20')],
    );
    const res = await svc.computeForUser('u1');

    const mute = res.positions.find((p) => p.id === 'h-mute')!;
    expect(mute.price).toBeNull();
    expect(mute.value).toBeNull();
    expect(mute.priceDate).toBeNull();

    const ok = res.positions.find((p) => p.id === 'h-ok')!;
    expect(ok.value).toBe('1500.00');
    expect(ok.priceDate).toBe('2026-07-20');

    expect(res.pricing).toEqual({
      pricedHoldings: 1,
      unpricedHoldings: 1,
      worthlessHoldings: 0,
      asOf: '2026-07-20',
      asOfByKind: { etf: '2026-07-20' },
      foreignCurrency: [],
    });
  });

  it('the positions page separates the dates by kind too', async () => {
    const coin = { ...line('h-btc', 'a-btc', null), name: 'BTC', ticker: 'BTC', kind: 'crypto' };
    const { svc } = await positions(
      [line('h-etf', 'a-etf', null), coin],
      [priceRow('a-etf', '150', '2026-07-20'), priceRow('a-btc', '150', '2026-07-29')],
    );
    const res = await svc.computeForUser('u1');
    expect(res.pricing.asOfByKind).toEqual({ etf: '2026-07-20', crypto: '2026-07-29' });
    expect(res.pricing.asOf).toBe('2026-07-20');
  });

  it('invents no loss equal to the cost basis', async () => {
    const { svc } = await positions([line('h-mute', 'a-dead', '1000')], []);
    const res = await svc.computeForUser('u1');
    // Valuing the line at zero would book a 1 000 EUR loss that never happened,
    // both on the line and in the unrealized total under it.
    expect(res.positions[0]!.gainAbs).toBeNull();
    expect(res.positions[0]!.gainPct).toBeNull();
    expect(res.summary.unrealized).toBe('0.00');
  });
});

describe('FeesService: an unpriced fund does not dilute the average TER', () => {
  it('leaves the unpriced line out of the invested base and of the annual cost', async () => {
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        positions: [
          {
            id: 'h-ok',
            accountId: 'acc',
            accountName: 'PEA',
            accountType: 'pea',
            name: 'World',
            kind: 'etf',
            ter: 0.2,
            value: 10000,
            feesTotal: null,
          },
          {
            id: 'h-mute',
            accountId: 'acc',
            accountName: 'PEA',
            accountType: 'pea',
            name: 'Injoignable',
            kind: 'etf',
            ter: 2,
            value: null,
            feesTotal: null,
          },
        ],
      }),
    };
    // Nothing dated on file: this case is about the two lines above and the average they
    // do or do not enter, so no operation, no order and no line for an order to belong to.
    // No account row either, so nothing is declared for a platform and the figures below
    // are the funds' own.
    const { db, seed } = await emptyDatabase();
    await seed('User', [{ id: USER, email: 'u1@example.test', username: 'u1', passwordHash: 'x' }]);
    const res = await new FeesService(db, positions as never, {} as never).build('u1');

    // Only the line we can value contributes: 10 000 invested, 0,2 % average.
    expect(res.investedValue).toBe(10000);
    expect(res.avgTer).toBeCloseTo(0.2, 6);
    const mute = res.funds.find((f) => f.name === 'Injoignable')!;
    expect(mute.value).toBeNull();
    expect(mute.annualCost).toBeNull();
    // And it sorts last rather than pretending to be the smallest line.
    expect(res.funds[res.funds.length - 1]!.name).toBe('Injoignable');
  });
});
