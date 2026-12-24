import { describe, it, expect } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { AccountsService } from './accounts.service';
import { ValuationService } from './valuation.service';

/**
 * The ceiling on what may be paid into a PEA, and the line this file exists to hold:
 * **the application never computes it**.
 *
 * 150 000 EUR is a ceiling on the versements. The value of the plan is not one: a PEA
 * worth 300 000 EUR after twenty years of gains has consumed no more of its ceiling than
 * the day the last euro was paid in. Neither is the sum of the buy orders: an order paid
 * for with the proceeds of a sale made inside the plan moved no money in, and a versement
 * waiting in the compte espèces bought nothing and appears in no order.
 *
 * What is proved here, in the order the figure travels:
 *
 *  - the reader's figure is stored with the day they stated it, and cleared together;
 *  - it reaches the screens only on an account whose type has a ceiling, and never as a
 *    zero standing in for "not told";
 *  - the estimate is what the orders add up to, offered with the count and the span it is
 *    made of, and it never becomes the stored figure on its own.
 */

const USER = 'u1';

/** One account of Alice's, a PEA unless a case says otherwise, and the orders a case needs. */
async function world(
  orders: Record<string, unknown>[] = [],
  account: Record<string, unknown> = {},
) {
  const t = await emptyDatabase();
  await t.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await t.seed('Account', [{ id: 'acc', userId: USER, name: 'PEA', type: 'pea', ...account }]);
  await t.seed(
    'Trade',
    orders.map((o) => ({ userId: USER, accountId: 'acc', quantity: '1', unitPrice: '1', ...o })),
  );
  const svc = new AccountsService(
    t.db,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const stored = () =>
    t.db.orm.public.Account.where({ id: 'acc' })
      .select('contributionsEur', 'contributionsStatedAt')
      .first();
  return { svc, stored };
}

const order = (over: Record<string, unknown> = {}) => ({
  date: new Date('2024-03-04T00:00:00.000Z'),
  side: 'buy',
  amount: '1000',
  currency: 'EUR',
  ...over,
});

describe('the amount paid in that the reader declares', () => {
  it('is written with the day it was declared', async () => {
    const { svc, stored } = await world();
    await svc.patch('u1', 'acc', { contributions: '42000.50' });
    const row = await stored();
    expect(row?.contributionsEur?.toString()).toBe('42000.5');
    expect(row?.contributionsStatedAt).toBeInstanceOf(Date);
  });

  it('goes back to nothing when the reader clears the field', async () => {
    // Both columns, and not just the figure: a date left behind would be the age of
    // nothing, and the screen would draw "déclaré le 14 août" under a card saying it does
    // not know. A stated figure has to be takeable back, or the first typo is permanent.
    const { svc, stored } = await world([], {
      contributionsEur: '42000',
      contributionsStatedAt: new Date('2026-08-14T09:12:00.000Z'),
    });
    await svc.patch('u1', 'acc', { contributions: '' });
    const row = await stored();
    expect(row?.contributionsEur).toBe(null);
    expect(row?.contributionsStatedAt).toBe(null);
  });

  it('stays where it is when the request does not mention it', async () => {
    const statedAt = new Date('2026-08-14T09:12:00.000Z');
    const { svc, stored } = await world([], {
      contributionsEur: '42000',
      contributionsStatedAt: statedAt,
    });
    await svc.patch('u1', 'acc', { institution: 'Parquet Direct' });
    const row = await stored();
    expect(row?.contributionsEur?.toString()).toBe('42000');
    expect(row?.contributionsStatedAt).toEqual(statedAt);
  });
});

describe('the estimate built from the buy orders', () => {
  it('adds the buys up and says how many orders it is made of', async () => {
    const { svc } = await world([
      order({ date: new Date('2023-08-11T00:00:00.000Z'), amount: '1500.25' }),
      order({ date: new Date('2026-05-02T00:00:00.000Z'), amount: '2000' }),
    ]);
    const estimate = await svc.contributionEstimate('u1', 'acc');
    expect(estimate.amountEur).toBe('3500.25');
    expect(estimate.orders).toBe(2);
    // The span, so the reader can weigh the figure against the plan they really opened:
    // a plan opened in 2019 and imported from 2023 on is short by four years of payments,
    // and this is the pair of dates that lets them see it.
    expect(estimate.from).toBe('2023-08-11');
    expect(estimate.to).toBe('2026-05-02');
  });

  it('asks for the buys alone, never the sales', async () => {
    // A sale is money coming back inside the plan and consumes no ceiling: an account
    // holding a buy and a later sale of the same size is estimated at the buy alone.
    const { svc } = await world([
      order(),
      order({ date: new Date('2025-01-10T00:00:00.000Z'), side: 'sell', amount: '1000' }),
    ]);
    const estimate = await svc.contributionEstimate('u1', 'acc');
    expect(estimate.amountEur).toBe('1000.00');
    expect(estimate.orders).toBe(1);
    expect(estimate.to).toBe('2024-03-04');
  });

  it('leaves an order in another currency out, and says so', async () => {
    // Nothing in this build converts money. Folding a 3 000 USD order into a euro total
    // would be the silent conversion the whole application refuses, so it is counted
    // apart and the screen can say the estimate is short by that many orders.
    const { svc } = await world([order(), order({ currency: 'USD', amount: '3000' })]);
    const estimate = await svc.contributionEstimate('u1', 'acc');
    expect(estimate.amountEur).toBe('1000.00');
    expect(estimate.orders).toBe(1);
    expect(estimate.otherCurrencyOrders).toBe(1);
  });

  it('answers zero and no date on an account with no order at all', async () => {
    // An ordinary pair: a plan carrying orders and no operation, and beside it an account
    // carrying neither. An estimate of nothing is a legitimate answer and must not read as
    // a plan nothing was ever paid into: the screen says it has nothing to propose.
    const { svc } = await world([]);
    const estimate = await svc.contributionEstimate('u1', 'acc');
    expect(estimate).toEqual({
      amountEur: '0.00',
      orders: 0,
      otherCurrencyOrders: 0,
      from: null,
      to: null,
    });
  });
});

/** Alice's one account, as a case states it, and its dated balances. */
async function valuationService(
  account: Record<string, unknown>,
  balances: Record<string, unknown>[] = [],
) {
  const t = await emptyDatabase();
  await t.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await t.seed('Account', [
    {
      id: 'acc',
      userId: USER,
      name: 'PEA',
      type: 'pea',
      createdAt: new Date('2023-01-01'),
      ...account,
    },
  ]);
  await t.seed(
    'ManualBalance',
    balances.map((b) => ({ accountId: 'acc', ...b })),
  );
  return new ValuationService(t.db);
}

describe('what the valuation says about the payments', () => {
  it('carries the declared amount and its date on a capped envelope', async () => {
    const svc = await valuationService({
      contributionsEur: '42000',
      contributionsStatedAt: new Date('2026-08-14T09:12:00.000Z'),
    });
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.contributionsEur).toBe('42000.00');
    expect(acc.contributionsStatedAt).toBe('2026-08-14');
  });

  it('carries nothing on an account whose type has no ceiling', async () => {
    // The figure is in the column, a reader may have stated it and then corrected the
    // type of their account, and it stops here: an assurance-vie takes what it is paid,
    // and a ceiling drawn on one would be a legal statement about the wrong product.
    const svc = await valuationService({ type: 'av', contributionsEur: '42000' });
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.contributionsEur).toBe(null);
    expect(acc.contributionsStatedAt).toBe(null);
  });

  it('answers null and never zero when nothing was declared', async () => {
    // The distinction the whole card exists for: "nothing paid in" is a figure and "not
    // told" is not one, and a zero here would be the application guessing.
    const svc = await valuationService({});
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.contributionsEur).toBe(null);
  });

  it('never mistakes the amount paid in for what the account is worth', async () => {
    // The trap this task is named after. A PEA holding 300 000 EUR has not overrun a
    // ceiling of 150 000: it has been paid 40 000 and has grown. The two figures travel
    // under two names on one payload, and the value never lands in the other one.
    const svc = await valuationService(
      {
        contributionsEur: '40000',
        contributionsStatedAt: new Date('2026-08-01T00:00:00.000Z'),
      },
      [{ balance: '300000', date: new Date('2026-08-01') }],
    );
    const acc = (await svc.computeForUser('u1')).accounts[0]!;
    expect(acc.valueEur).toBe('300000.00');
    expect(acc.contributionsEur).toBe('40000.00');
  });
});
