import { describe, it, expect } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { ValuationService } from './valuation.service';
import { RealEstateService } from '../real-estate/real-estate.service';

/**
 * A value nobody quotes still ages, and the payload has to say so.
 *
 * The freshness table beside this one covers the four kinds the product prices,
 * every one of them carrying a quote date. An account valued by a balance the
 * reader typed (a flat, a share of a property fund, a crowdlending position)
 * enters none of it: whatever day it was written, it weighs in today's net worth
 * exactly like an ETF refreshed this morning, and those are often the largest
 * figures on the page.
 *
 * What is held here is the fact travelling with the figure, and nothing more.
 * There is no threshold to assert because there is deliberately none: a flat has
 * no refresh cadence to be late against, so a rule would put a permanent reserve
 * on an account nobody can ever bring back in line.
 */

const USER = 'u1';

interface Balance {
  balance: string;
  date: Date;
}

/** One account of the reader's, a flat unless a case says otherwise, and its balances. */
async function seeded(
  over: Record<string, unknown>,
  balances: Balance[],
  id = 'acc',
): Promise<Awaited<ReturnType<typeof emptyDatabase>>> {
  const t = await emptyDatabase();
  await t.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await t.seed('Account', [
    {
      id,
      userId: USER,
      name: 'Appartement',
      type: 'real_estate',
      createdAt: new Date('2021-01-01'),
      ...over,
    },
  ]);
  await t.seed(
    'ManualBalance',
    balances.map((b) => ({ accountId: id, ...b })),
  );
  return t;
}

async function valuationService(over: Record<string, unknown>, balances: Balance[]) {
  // No dated lot anywhere in this file: every line below is held in the quantity that
  // was stated, which is the state the cases here are about.
  return new ValuationService((await seeded(over, balances)).db);
}

const balance = (amount: string, date: string): Balance => ({
  balance: amount,
  date: new Date(`${date}T00:00:00.000Z`),
});

describe("ValuationService: the stated balance's date travels with the amount", () => {
  it('serves the day of the balance carrying the value', async () => {
    const svc = await valuationService({}, [balance('320000', '2021-04-18')]);
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('320000.00');
    expect(acc.balanceAsOf).toBe('2021-04-18');
  });

  it('takes the day of the balance kept, not that of an older correction', async () => {
    // The query hands the rows back newest first and the valuation reads the first
    // of them. The date has to describe that one: naming an older row would age a
    // figure that was updated last month.
    const svc = await valuationService({}, [
      balance('320000', '2021-04-18'),
      balance('340000', '2026-06-30'),
    ]);
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('340000.00');
    expect(acc.balanceAsOf).toBe('2026-06-30');
  });

  it('stays null on a securities account, which has no stated value', async () => {
    const t = await seeded({ type: 'pea' }, []);
    await t.seed('Asset', [
      { id: 'a-etf', userId: USER, kind: 'etf', name: 'ETF', currency: 'EUR' },
    ]);
    await t.seed('Holding', [{ accountId: 'acc', assetId: 'a-etf', quantity: '10' }]);
    await t.seed('PriceHistory', [
      { assetId: 'a-etf', price: '150', date: new Date('2026-07-20T00:00:00.000Z') },
    ]);
    const svc = new ValuationService(t.db);
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    // Its freshness is the quote's, and that one is judged against a threshold.
    // Two different questions, two different fields, and neither answers for the
    // other.
    expect(acc.priceAsOf).toBe('2026-07-20');
    expect(acc.balanceAsOf).toBeNull();
  });

  it('lets no balance date enter the quote freshness thresholds', async () => {
    // A balance from 2021 must not become the oldest "price" of the total: it
    // would fire the stale-quote caveat, which says a source stopped answering,
    // about an account no source was ever going to answer for.
    const svc = await valuationService({}, [balance('320000', '2021-04-18')]);
    const res = await svc.computeForUser('u1');
    expect(res.pricing.asOf).toBeNull();
    expect(res.pricing.asOfByKind).toEqual({});
  });
});

describe('RealEstateService: the property carries the day of its last estimate', () => {
  async function realEstateService(balances: Balance[]) {
    return new RealEstateService((await seeded({}, balances, 'p1')).db);
  }

  it('serves the date of the value the card shows', async () => {
    const svc = await realEstateService([balance('320000', '2021-04-18')]);
    const res = await svc.computeForUser('u1');
    expect(res.properties[0]!.value).toBe(320000);
    expect(res.properties[0]!.balanceAsOf).toBe('2021-04-18');
  });

  it('serves null for a property never estimated', async () => {
    // The value falls back to zero there, and inventing a day for it would date a
    // figure nobody wrote.
    const svc = await realEstateService([]);
    const res = await svc.computeForUser('u1');
    expect(res.properties[0]!.value).toBe(0);
    expect(res.properties[0]!.balanceAsOf).toBeNull();
  });
});
