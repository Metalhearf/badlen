// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { computeAllocation, computeNetWorth, type ValuedPosition } from '@badlen/shared';
import { emptyDatabase } from '../common/test-db';
import type { ValuationService } from '../accounts/valuation.service';
import type { RealEstateService } from '../real-estate/real-estate.service';
import { ProfileService } from '../profile/profile.service';
import { RecommendationsService } from '../recommendations/recommendations.service';

/**
 * One share of the wealth, on every screen that names it.
 *
 * "What share of the wealth is this sum" had three answers. The ring of
 * /patrimoine divided by gross assets, /profil recomputed over `netWorth.gross`, and
 * /conseils recomputed twice in one file, over `netWorth.gross` for the class shares
 * and over `netWorth.net` for the cash one, ninety lines apart. On a book carrying debt
 * the last of those is a different number: 20 000 € of cash out of 400 000 of assets and
 * 180 000 of debt is 5,0 % on the ring and 9,1 % on the advice card, in the same second,
 * to the same reader, and the "Part de liquidités élevée" warning reads a threshold off
 * the inflated figure.
 *
 * `splitAllocation` owns the question now and the screens read its answer back through
 * `shareOfWealth`. What is pinned here is the agreement itself, screen against screen,
 * on a book chosen so that the two old denominators cannot coincide.
 */

/** 400 000 € of assets, 20 000 of them liquid, against 180 000 of debt. */
const BOOK: ValuedPosition[] = [
  { assetClass: 'equities', valueEur: '380000' },
  { assetClass: 'cash', valueEur: '20000' },
  { assetClass: 'real_estate', valueEur: '180000', liability: true },
];

const nw = computeNetWorth(BOOK);
const allocation = computeAllocation(BOOK).map((a) => ({
  ...a,
  valueEur: new Decimal(a.valueEur).toFixed(2),
}));

/** What /patrimoine draws for the liquidities: the ring's own arc, in percent. */
const RING_CASH_PCT = allocation.find((a) => a.assetClass === 'cash')!.pct;

/** The same euros over the other denominator, which is what the defect published. */
const OVER_NET_WORTH = new Decimal('20000').div(nw.net).mul(100).toNumber();

/**
 * The valuation these screens are handed.
 *
 * `netWorth` is overridable so a test can poison it: no screen divides by it any more,
 * and a fixture that keeps it truthful cannot tell whether one still does.
 */
const valuationWith = (
  netWorth = {
    gross: new Decimal(nw.gross).toFixed(2),
    liabilities: new Decimal(nw.liabilities).toFixed(2),
    net: new Decimal(nw.net).toFixed(2),
  },
) => ({
  computeForUser: vi.fn().mockResolvedValue({
    netWorth,
    allocation,
    accounts: [
      {
        id: 'courant-1',
        name: 'Compte courant',
        type: 'courant',
        institution: null,
        assetClass: 'cash',
        valueEur: '20000.00',
        gainAbs: null,
        gainPct: null,
        costBasis: null,
        archived: false,
        openedAt: null,
      },
    ],
    pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: '2026-09-20' },
  }),
});

/**
 * The percentage a sentence states, read back out of it. `\s` covers the narrow no-break
 * space French number formatting puts inside a figure.
 */
const percentIn = (sentence: string): string => sentence.match(/\d[\d\s,.]*%/)?.[0] ?? '';

/** The reader, with a current account and no goal, category or investor profile. */
async function world() {
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'user-1', email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await seed('Account', [
    { id: 'courant-1', userId: 'user-1', name: 'Compte courant', type: 'checking' },
  ]);
  return { db, seed };
}

async function recommendations(valuation = valuationWith()) {
  const { db, seed } = await world();
  // 12 000 € of spending over the window: a month costs 1 000, so 20 000 of cash is
  // twenty months of reserve. Well past the course's nine, which is the branch whose
  // card writes the share of the wealth out in words. The history goes back to 2020, so
  // the window is a whole year.
  await seed('Transaction', [
    {
      accountId: 'courant-1',
      date: new Date(),
      amount: '-12000',
      label: 'Dépenses de l’année',
      searchText: 'depenses de l annee',
      dedupHash: 'tx-1',
    },
    {
      accountId: 'courant-1',
      date: new Date('2020-01-01'),
      amount: '100',
      label: 'Ouverture',
      searchText: 'ouverture',
      dedupHash: 'tx-0',
    },
  ]);
  const positions = {
    computeForUser: vi.fn().mockResolvedValue({
      summary: { unrealized: 0, realized: 0, total: 0 },
      positions: [],
    }),
  };
  return new RecommendationsService(
    db,
    valuation as unknown as ValuationService,
    positions as never,
  );
}

async function profile(valuation = valuationWith()) {
  const { db } = await world();
  const realEstate = {
    computeForUser: vi.fn().mockResolvedValue({ loans: [], properties: [] }),
  };
  return new ProfileService(
    db,
    valuation as unknown as ValuationService,
    realEstate as unknown as RealEstateService,
  );
}

describe('the share of wealth, on a book carrying debts', () => {
  it('really separates the two denominators, or this file proves nothing', () => {
    expect(RING_CASH_PCT).toBe(5);
    expect(Math.round(OVER_NET_WORTH * 10) / 10).toBe(9.1);
  });

  it('announces on the advice page the figure the wealth screen draws', async () => {
    const res = await (await recommendations()).build('user-1');
    const card = res.recommendations.find((r) => r.id === 'liquidity');

    // The sentence names the share, so the number in it is the one the reader compares
    // with the ring. Formatted as the card formats it, from the ring's own percentage.
    expect(percentIn(card!.detail)).toBe(
      percentIn(`${RING_CASH_PCT.toLocaleString('fr-FR', { maximumFractionDigits: 0 })}\u202f%`),
    );
    expect(card!.detail).not.toContain('9\u202f%');
  });

  it('announces on the profile the figure the wealth screen draws', async () => {
    const res = await (await profile()).build('user-1');
    expect(res.risk.byClass.find((b) => b.assetClass === 'cash')?.pct).toBe(RING_CASH_PCT);
  });

  /**
   * No caller carries a denominator any more, which is the whole of the change: the share
   * left `splitAllocation` already answered and these two screens hand it on. Proven by
   * taking `netWorth` away from them, a figure that cannot be divided by, and finding
   * both still naming the arc the ring draws. Before, /conseils read 9,1 % off `net` and
   * /profil read its percentages off `gross`, so this fixture would have put a hundred
   * thousand percent on both.
   */
  it('divides nothing by the net worth, gross or net', async () => {
    const poisoned = { gross: '0.02', liabilities: '0.01', net: '0.01' };

    const res = await (await recommendations(valuationWith(poisoned))).build('user-1');
    const card = res.recommendations.find((r) => r.id === 'liquidity');
    expect(percentIn(card!.detail)).toBe('5\u202f%');

    const prof = await (await profile(valuationWith(poisoned))).build('user-1');
    expect(prof.risk.byClass.find((b) => b.assetClass === 'cash')?.pct).toBe(RING_CASH_PCT);
  });

  /**
   * The threshold that reads the share. 20 000 € of cash is 5 % of this book's assets and
   * 9,1 % of its net worth: neither crosses 40, so what this pins is the rule rather than
   * a flip. The warning is read off the figure the reader is shown, so a book at 8 % on
   * the ring cannot trip a rule announcing "part de liquidités élevée", which reading it
   * off net worth would do at 41 %.
   */
  it('reads the high-cash threshold off the share that is shown', async () => {
    const res = await (await recommendations()).build('user-1');
    const card = res.recommendations.find((r) => r.id === 'liquidity');
    expect(card!.title).not.toBe('Part de liquidités élevée');
  });
});
