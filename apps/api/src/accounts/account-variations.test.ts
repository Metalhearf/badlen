import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakePrisma } from '../common/fake-prisma';
import * as valuation from '../common/history-valuation';
import { AccountPerformanceService } from './account-performance.service';
import { overWindow } from './period-param';

/**
 * The variation of every account, read in one pass instead of one request per row.
 *
 * A table of accounts carrying a year-to-date column asks the same question of every row
 * it draws. Asking the single-account route once per row is four database round trips
 * per account, so there is a second entry point that reads the four tables once for the
 * whole set. The risk that creates is the one this file exists to close: two entry
 * points into one rule are two places for the rule to be, and a reader whose row says
 * +5.9 % while the tab it opens says +7.1 % has no way of telling which is true.
 *
 * So the assertion is not "the batch returns plausible figures". It is that, account by
 * account, the batch returns *the same object* the single-account route returns. Anything
 * that drifts in one and not the other fails here rather than on screen.
 */

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const valuedDays = vi.hoisted(() => ({ count: 0 }));
vi.mock('../common/history-valuation', async (importOriginal) => {
  const real = await importOriginal<typeof valuation>();
  return {
    ...real,
    historyValuer: (input: Parameters<typeof real.historyValuer>[0]) => {
      const valueDay = real.historyValuer(input);
      return (t: number) => {
        valuedDays.count++;
        return valueDay(t);
      };
    },
  };
});

/** An account row with the columns the walk reads. */
const account = (id: string, userId: string, type: string) => ({
  id,
  userId,
  name: id,
  type,
  currency: 'EUR',
  institution: null,
  archivedAt: null,
  createdAt: day('2025-06-01'),
});

/**
 * Two readers, and between them the three shapes an account comes in: one valued from
 * securities it holds dated lots on, one valued from balances somebody typed, and one
 * belonging to somebody else.
 */
function world(extra?: (db: FakePrisma) => void) {
  const db = new FakePrisma();
  db.seed('user', [
    { id: 'alice', email: 'a@b.test', role: 'user' },
    { id: 'bob', email: 'b@b.test', role: 'user' },
  ]);
  db.seed('account', [
    account('acc-pea', 'alice', 'pea'),
    account('acc-livret', 'alice', 'livret'),
    account('acc-bob', 'bob', 'pea'),
  ]);
  db.seed('asset', [
    { id: 'asset-1', userId: 'alice', name: 'ETF Monde', kind: 'etf', currency: 'EUR' },
    { id: 'asset-2', userId: 'bob', name: 'ETF Monde', kind: 'etf', currency: 'EUR' },
  ]);
  db.seed('holding', [
    {
      id: 'hold-1',
      accountId: 'acc-pea',
      assetId: 'asset-1',
      quantity: '10',
      entryDate: null,
      createdAt: day('2025-06-01'),
      worthlessAt: null,
    },
    {
      id: 'hold-2',
      accountId: 'acc-bob',
      assetId: 'asset-2',
      quantity: '4',
      entryDate: null,
      createdAt: day('2025-06-01'),
      worthlessAt: null,
    },
  ]);
  db.seed('priceHistory', [
    { id: 'p1', assetId: 'asset-1', date: day('2026-01-02'), price: '100', currency: 'EUR' },
    { id: 'p2', assetId: 'asset-1', date: day('2026-04-01'), price: '130', currency: 'EUR' },
    { id: 'p3', assetId: 'asset-2', date: day('2026-01-02'), price: '900', currency: 'EUR' },
    { id: 'p4', assetId: 'asset-2', date: day('2026-04-01'), price: '910', currency: 'EUR' },
  ]);
  db.seed('trade', [
    {
      id: 'lot-1',
      userId: 'alice',
      accountId: 'acc-pea',
      assetId: 'asset-1',
      date: day('2026-02-10'),
      side: 'buy',
      quantity: '4',
      amount: '440',
    },
  ]);
  db.seed('manualBalance', [
    { id: 'b1', accountId: 'acc-livret', date: day('2026-01-05'), balance: '7500' },
    { id: 'b2', accountId: 'acc-livret', date: day('2026-05-05'), balance: '7620' },
  ]);
  extra?.(db);
  return new AccountPerformanceService(db.client());
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(day('2026-06-15'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Every account's variation, read in one pass", () => {
  it('says of each account exactly what its own route says', async () => {
    const svc = world();

    const batch = await svc.forAllAccounts('alice', 'ytd');

    expect(batch.window).toBe('ytd');
    for (const row of batch.accounts) {
      const alone = await svc.forAccount('alice', row.accountId, overWindow('ytd'));
      expect(row.flowsKnown).toBe(alone.flowsKnown);
      expect(row.change).toEqual(alone.change);
    }
  });

  it('hands a security held on two accounts its prices on both', async () => {
    const svc = world((db) => {
      db.seed('account', [account('acc-cto', 'alice', 'cto')]);
      db.seed('holding', [
        {
          id: 'hold-3',
          accountId: 'acc-cto',
          assetId: 'asset-1',
          quantity: '2',
          entryDate: null,
          createdAt: day('2025-06-01'),
          worthlessAt: null,
        },
      ]);
    });

    const batch = await svc.forAllAccounts('alice', 'ytd');

    for (const id of ['acc-pea', 'acc-cto']) {
      const row = batch.accounts.find((it) => it.accountId === id)!;
      expect(row.change).not.toBeNull();
      expect(row.change).toEqual((await svc.forAccount('alice', id, overWindow('ytd'))).change);
    }
  });

  it("serves one row per account of the reader, and none of another's", async () => {
    const batch = await world().forAllAccounts('alice', 'ytd');

    expect(batch.accounts.map((it) => it.accountId).sort()).toEqual(['acc-livret', 'acc-pea']);
  });

  it('keeps an account with a stated balance out of the performances, and says so', async () => {
    // The whole reason `flowsKnown` travels with the figure: a passbook going from 7 500
    // to 7 620 records neither a deposit nor a month of interest, so the euro difference
    // is true and the percentage beside it would be an invention. The surface withholds
    // the ratio on this flag, and the flag has to survive the batch.
    const rows = (await world().forAllAccounts('alice', 'ytd')).accounts;

    expect(rows.find((it) => it.accountId === 'acc-livret')?.flowsKnown).toBe(false);
    expect(rows.find((it) => it.accountId === 'acc-pea')?.flowsKnown).toBe(true);
  });

  it('serves nothing at all to a reader who owns no account', async () => {
    expect((await world().forAllAccounts('carol', 'ytd')).accounts).toEqual([]);
  });
});

describe('the variations of a long history', () => {
  it('values two days an account on the quotes of its window, letting other readers in', async () => {
    vi.useRealTimers();
    const db = new FakePrisma();
    const ids = Array.from({ length: 40 }, (_, i) => `acc-${i}`);
    db.seed(
      'account',
      ids.map((id) => account(id, 'alice', 'cto')),
    );
    db.seed('asset', [{ id: 'fund', userId: 'alice', name: 'Fund', kind: 'etf', currency: 'EUR' }]);
    db.seed(
      'holding',
      ids.map((id) => ({
        id: `h-${id}`,
        accountId: id,
        assetId: 'fund',
        quantity: '1',
        entryDate: null,
        createdAt: day('1990-01-01'),
        worthlessAt: null,
      })),
    );
    const today = Date.UTC(2026, 10, 9);
    db.seed(
      'priceHistory',
      Array.from({ length: 10_000 }, (_, i) => ({
        id: `p${i}`,
        assetId: 'fund',
        date: new Date(today - i * 86_400_000),
        price: String(100 + (i % 7)),
        currency: 'EUR',
      })),
    );
    const client = db.client();
    const read = vi.spyOn(client.priceHistory, 'findMany');
    const svc = new AccountPerformanceService(client);

    valuedDays.count = 0;
    let finished = false;
    let letIn = false;
    setImmediate(() => (letIn = !finished));
    const { accounts } = await svc.forAllAccounts('alice', '1y');
    finished = true;

    expect(accounts.every((it) => it.change !== null)).toBe(true);
    expect(valuedDays.count).toBeLessThanOrEqual(2 * ids.length);
    // A year of the 27 on file, not all of them.
    expect(((await read.mock.results[0]!.value) as unknown[]).length).toBeLessThanOrEqual(366);
    expect(letIn).toBe(true);
  });

  it('agrees with the route of an account empty on the window start or at the end', async () => {
    const svc = world((db) => {
      db.seed('account', [
        account('acc-late', 'alice', 'cto'),
        account('acc-sold', 'alice', 'cto'),
      ]);
      db.seed('holding', [
        {
          id: 'h-late',
          accountId: 'acc-late',
          assetId: 'asset-1',
          quantity: '3',
          entryDate: day('2026-03-01'),
          createdAt: day('2026-03-01'),
          worthlessAt: null,
        },
        {
          id: 'h-sold',
          accountId: 'acc-sold',
          assetId: 'asset-1',
          quantity: '0',
          entryDate: null,
          createdAt: day('2025-06-01'),
          worthlessAt: null,
        },
      ]);
      db.seed('priceHistory', [
        { id: 'p5', assetId: 'asset-1', date: day('2025-12-01'), price: '90', currency: 'EUR' },
        { id: 'p6', assetId: 'asset-1', date: day('2026-02-01'), price: '110', currency: 'EUR' },
      ]);
      db.seed('trade', [
        {
          id: 'lot-in',
          userId: 'alice',
          accountId: 'acc-sold',
          assetId: 'asset-1',
          date: day('2025-11-01'),
          side: 'buy',
          quantity: '5',
          amount: '450',
        },
        {
          id: 'lot-out',
          userId: 'alice',
          accountId: 'acc-sold',
          assetId: 'asset-1',
          date: day('2026-03-01'),
          side: 'sell',
          quantity: '5',
          amount: '600',
        },
      ]);
    });

    const batch = await svc.forAllAccounts('alice', 'ytd');

    for (const id of ['acc-late', 'acc-sold']) {
      const row = batch.accounts.find((it) => it.accountId === id)!;
      expect(row.change).not.toBeNull();
      expect(row.change).toEqual((await svc.forAccount('alice', id, overWindow('ytd'))).change);
    }
  });
});

describe('the variation of an account holding lines its curve cannot value', () => {
  it('counts no money paid into an unquoted line or a deleted one', async () => {
    const svc = world((db) => {
      db.seed('account', [account('acc-cto', 'alice', 'cto')]);
      db.seed('asset', [
        { id: 'flat', userId: 'alice', name: 'ETF', kind: 'etf', currency: 'EUR' },
        { id: 'usd', userId: 'alice', name: 'Share', kind: 'stock', currency: 'USD' },
      ]);
      const line = (id: string, assetId: string, quantity: string, entry: string) => ({
        id,
        accountId: 'acc-cto',
        assetId,
        quantity,
        entryDate: day(entry),
        createdAt: day(entry),
        worthlessAt: null,
      });
      db.seed('holding', [
        line('h-flat', 'flat', '100', '2026-01-02'),
        line('h-usd', 'usd', '50', '2026-03-02'),
      ]);
      db.seed('priceHistory', [
        { id: 'f1', assetId: 'flat', date: day('2026-01-02'), price: '100', currency: 'EUR' },
        { id: 'f2', assetId: 'flat', date: day('2026-06-01'), price: '100', currency: 'EUR' },
      ]);
      const lot = (id: string, assetId: string, date: string, side: string, amount: string) => ({
        id,
        userId: 'alice',
        accountId: 'acc-cto',
        assetId,
        date: day(date),
        side,
        quantity: assetId === 'flat' ? '100' : '1',
        amount,
      });
      db.seed('trade', [
        lot('t-flat', 'flat', '2026-01-02', 'buy', '10000'),
        lot('t-usd', 'usd', '2026-03-02', 'buy', '5000'),
        // A line sold then deleted: its lots stay, its value is in no point.
        lot('t-gone-in', 'gone', '2026-01-10', 'buy', '1000'),
        lot('t-gone-out', 'gone', '2026-03-02', 'sell', '1200'),
      ]);
    });

    const { flowsKnown, change } = await svc.forAccount('alice', 'acc-cto', overWindow('ytd'));

    // The value never moved, so neither does the figure.
    expect(flowsKnown).toBe(true);
    expect(change).toMatchObject({ startValue: '10000', endValue: '10000', abs: '0', pct: 0 });
  });
});

describe('the variation of an envelope whose typed cash moved', () => {
  /** A PEA holding a fund flat at 100 all year, and the cash balances given. */
  const pea = (balances: { date: string; balance: string; changeKind?: string }[]) =>
    world((db) => {
      db.seed('account', [account('acc-cash', 'alice', 'pea')]);
      db.seed('asset', [
        { id: 'flat', userId: 'alice', name: 'ETF', kind: 'etf', currency: 'EUR' },
      ]);
      db.seed('holding', [
        {
          id: 'h-flat',
          accountId: 'acc-cash',
          assetId: 'flat',
          quantity: '100',
          entryDate: day('2026-01-02'),
          createdAt: day('2026-01-02'),
          worthlessAt: null,
        },
      ]);
      db.seed('priceHistory', [
        { id: 'f1', assetId: 'flat', date: day('2026-01-02'), price: '100', currency: 'EUR' },
        { id: 'f2', assetId: 'flat', date: day('2026-06-01'), price: '100', currency: 'EUR' },
      ]);
      db.seed(
        'manualBalance',
        balances.map((b, i) => ({
          id: `cash-${i}`,
          accountId: 'acc-cash',
          date: day(b.date),
          balance: b.balance,
          changeKind: b.changeKind ?? null,
        })),
      );
    });

  it('claims no return over cash nobody said was a deposit or a gain', async () => {
    const svc = pea([{ date: '2026-03-02', balance: '5000' }]);
    const { flowsKnown, change } = await svc.forAccount('alice', 'acc-cash', overWindow('ytd'));
    expect(flowsKnown).toBe(false);
    expect(change?.abs).toBe('5000');
  });

  it('takes a step the reader called a transfer out of the gain', async () => {
    const svc = pea([
      { date: '2026-01-02', balance: '1000' },
      { date: '2026-03-02', balance: '6000', changeKind: 'transfer' },
    ]);
    const { flowsKnown, change } = await svc.forAccount('alice', 'acc-cash', overWindow('ytd'));
    expect(flowsKnown).toBe(true);
    expect(change).toMatchObject({ contributions: '5000', abs: '0', pct: 0 });
  });
});
