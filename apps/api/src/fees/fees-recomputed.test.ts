// @vitest-environment node
// Arithmetic only: nothing here renders, so nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { FeesService } from './fees.service';
import type { PositionsService } from '../positions/positions.service';
import { emptyDatabase } from '../common/test-db';

/**
 * The cost-of-ownership page, recomputed by hand.
 *
 * Every figure below was worked out on the side, from the rows the case states, and is
 * written here as the arithmetic that produced it rather than as a number somebody once
 * saw the service answer. A suite that calls the service and freezes whatever comes back
 * proves the service has not changed; it cannot say the service is right.
 *
 * What only a hand recomputation catches, and what these cases exist to keep caught:
 *   - a page that dropped every euro of brokerage a fee-less import had left in the
 *     line's typed column, which on an imported portfolio is nearly all of it (the
 *     resolution rule itself is held one file away, in common/lot-quantity.test.ts);
 *   - a ratio that answered zero when it had nothing to divide by.
 *
 * The two figures the reader can put side by side and find different are pinned here as
 * that difference, because both are right and neither is obvious: the bars of the annual
 * chart add up to less than the total paid, and the funds table's annual costs add up to
 * less than the projection they sit under. The screen says why in both places.
 */

/** An operation carrying a fee or a tax, and the account it sits on. */
interface Operation {
  fee: string | null;
  tax: string | null;
  date: Date;
  account: { id: string; name: string; type: string };
}

/**
 * The accounts of a portfolio, read back off what sits on them.
 *
 * The rows a reader holds are not stated twice in these cases: a line and an operation
 * each name the account they belong to, so the account list is those names. It is the
 * list the page reads its categories from, and a case that handed none would be a reader
 * whose lines hang off no account at all, a shape the service can only answer 'autre'
 * about, and one no database produces.
 *
 * Nothing is declared on any of them, which is what these recomputations pin: every
 * figure below is the funds' and the operations' own.
 */
function accountsOf(positions: unknown[], txs: Operation[]) {
  const rows = new Map<string, { id: string; name: string; type: string }>();
  for (const p of positions as { accountId: string; accountName: string; accountType: string }[]) {
    rows.set(p.accountId, { id: p.accountId, name: p.accountName, type: p.accountType });
  }
  for (const t of txs) {
    rows.set(t.account.id, t.account);
  }
  return [...rows.values()].map((a) => ({
    ...a,
    realEstateKind: null,
    archivedAt: null,
    platformFeeAnnual: null,
    platformFeeAnnualPct: null,
  }));
}

/** The page built over one portfolio, stated row by row. */
async function page(positions: unknown[], txs: Operation[] = []) {
  const positionsService = {
    computeForUser: () => Promise.resolve({ positions }),
  } as unknown as PositionsService;
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u', email: 'u@example.test', username: 'u', passwordHash: 'x' }]);
  await seed(
    'Account',
    accountsOf(positions, txs).map((a) => ({ ...a, userId: 'u' })),
  );
  await seed(
    'Transaction',
    txs.map((t, i) => ({
      accountId: t.account.id,
      date: t.date,
      amount: '0',
      fee: t.fee,
      tax: t.tax,
      label: 'Frais',
      searchText: 'frais',
      dedupHash: `op-${i}`,
    })),
  );
  return new FeesService(db, positionsService, {} as never).build('u');
}

const line = (over: Record<string, unknown>) => ({
  id: 'h',
  accountId: 'a',
  accountName: 'PEA',
  accountType: 'pea',
  name: 'Ligne',
  kind: 'etf',
  value: null,
  feesTotal: null,
  ter: null,
  ...over,
});

/**
 * A portfolio shaped like one that was imported: two securities lines whose brokerage is
 * the amount typed on them, a coin line that has paid its own, and two operations
 * carrying a fee and a tax. Every account is a different one, so no total can come out
 * right by two of them being added into the same place.
 */
const IMPORTED = [
  line({ id: 'h1', accountId: 'pea', accountName: 'PEA', value: 40000, ter: 0.2, feesTotal: 90 }),
  line({
    id: 'h2',
    accountId: 'cto',
    accountName: 'Compte-titres',
    accountType: 'cto',
    value: 10000,
    feesTotal: 12,
  }),
  line({
    id: 'h3',
    accountId: 'wallet',
    accountName: 'Grimoire',
    accountType: 'crypto_wallet',
    kind: 'crypto',
    value: 5000,
    feesTotal: 3,
  }),
];

const OPERATIONS: Operation[] = [
  {
    fee: '5',
    tax: '2',
    date: new Date('2024-06-01'),
    account: { id: 'pea', name: 'PEA', type: 'pea' },
  },
  {
    fee: '1.5',
    tax: null,
    date: new Date('2025-06-01'),
    account: { id: 'cto', name: 'Compte-titres', type: 'cto' },
  },
];

describe('The fees page, recomputed by hand', () => {
  it('adds up what was paid, line by line and operation by operation', async () => {
    const r = await page(IMPORTED, OPERATIONS);
    expect(r.holdingsFees).toBe(102); // 90 + 12, the coin's 3 being on no invested line
    expect(r.transactionFees).toBe(8.5); // (5 + 2) + 1.5
    expect(r.totalPaid).toBe(110.5); // 102 + 8.5
    // The wallet has paid its own brokerage and it is not on this page: counted here, it
    // would sit above a base its 5 000 is absent from, which is the whole of the defect.
    expect(r.byAccount).toEqual([
      { accountId: 'pea', name: 'PEA', category: 'investissement', fees: 97 }, // 90 + 7
      { accountId: 'cto', name: 'Compte-titres', category: 'investissement', fees: 13.5 },
    ]);
    // The one identity the two halves of the page owe each other.
    expect(r.byAccount.reduce((s, a) => s + a.fees, 0)).toBe(r.totalPaid);
  });

  it("states the cumulative fees against today's invested value, coins excluded", async () => {
    const r = await page(IMPORTED, OPERATIONS);
    expect(r.investedValue).toBe(50000); // 40000 + 10000, the coin is not invested value
    // 110.5 / 50000 = 0.221 %: the same lines above and below, which is what makes the
    // figure a ratio of anything. The tile still says it is a cumulative and not a rate.
    expect(r.pctOfInvested).toBe(0.22);
  });

  it('projects the whole invested value at the average rate of the lines declaring one', async () => {
    const r = await page(IMPORTED, OPERATIONS);
    // Only the PEA line declares a rate: 40000 * 0.2 % = 80 a year over 40000 rated, so
    // the average is 0.2 %. It is then charged on the whole 50000, the undeclared line
    // included: 100 a year, 2000 over twenty years.
    expect(r.avgTer).toBe(0.2);
    expect(r.projected).toEqual({
      years: 20,
      ter: 0.2,
      amount: 2000,
      terAmount: 2000,
      platformAmount: 0,
    });
    // And the column the reader can add up says 80, not 100: the line declaring nothing
    // shows no annual cost while being charged the average above. The gap is the
    // projection's own assumption, and the tile now states it.
    const shown = r.funds.reduce((s, f) => s + (f.annualCost ?? 0), 0);
    expect(shown).toBe(80);
    expect(r.projected.amount / r.projected.years).toBeGreaterThan(shown);
  });

  it('leaves the yearly bars under the total, by the amount carrying no date', async () => {
    const r = await page(IMPORTED, OPERATIONS);
    // The operations are the only dated thing here: no order is on file, and the three
    // lines carry a cumulative amount with no date in it.
    expect(r.byYear).toEqual([
      { year: 2024, fees: 7 },
      { year: 2025, fees: 1.5 },
    ]);
    const dated = r.byYear.reduce((s, y) => s + y.fees, 0);
    expect(dated).toBe(8.5);
    expect(r.totalPaid - dated).toBe(102); // exactly what was typed on the invested lines
  });

  it('projects at the exact average rate, not at the rounded one that is shown', async () => {
    // (30000 * 0.15 + 10000 * 0.4) / 40000 = 0.2125 %, printed as 0.21.
    const r = await page([
      line({ id: 'h1', value: 30000, ter: 0.15 }),
      line({ id: 'h2', accountId: 'cto', value: 10000, ter: 0.4 }),
    ]);
    expect(r.avgTer).toBe(0.21);
    expect(r.projected.ter).toBe(0.21);
    // 40000 * 0.2125 % * 20 = 1700. Rounding the rate first and multiplying by twenty
    // would print 1680 under a rate of 0.21, and the reader would have no way of telling
    // which of the two the projection was made at.
    expect(r.projected.amount).toBe(1700);
    expect(r.projected.amount).not.toBe(1680);
  });
});
