// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { categorizedShare } from './categorized-share';
import { InsightsService } from '../insights/insights.service';
import { AchievementsService } from '../achievements/achievements.service';

/**
 * One filing figure, one rounding, two screens.
 *
 * "Quelle part de mes opérations est catégorisée" was counted twice, by the same pair of
 * queries written out in two files, and rounded apart: `Math.round` on the completeness
 * card of /insights, `Math.floor` on the two badges of /progression. At 79,6 % the card
 * wrote "80 %" while the badge for 80 % sat unearned at 79/80, in the same second, to the
 * same reader. `categorizedShare` is the one answer now, and it floors, see the reason
 * written beside it.
 */

const FILED = 796;
const TOTAL = 1000;

function insights() {
  const prisma = {
    netWorthSnapshot: { findMany: () => Promise.resolve([]) },
    transaction: {
      findMany: () => Promise.resolve([]),
      count: ({ where }: { where: { categoryId?: unknown } }) =>
        Promise.resolve(where.categoryId === undefined ? TOTAL : FILED),
    },
    category: { findMany: () => Promise.resolve([]) },
  };
  const valuation = {
    computeForUser: () =>
      Promise.resolve({
        netWorth: { gross: '10000.00', liabilities: '0.00', net: '10000.00' },
        allocation: [{ assetClass: 'cash', valueEur: '10000.00', pct: 100 }],
        accounts: [{ valueEur: '10000.00', gainAbs: null, gainPct: null }],
        pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
      }),
  };
  return new InsightsService(prisma as never, valuation as never);
}

function achievements() {
  const prisma = {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        isDemo: false,
        createdAt: new Date(Date.now() - 400 * 86_400_000),
        investorProfile: null,
        totpEnabled: false,
      }),
    },
    userAchievement: {
      findMany: vi.fn().mockResolvedValue([]),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      upsert: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    account: { count: vi.fn().mockResolvedValue(1) },
    netWorthSnapshot: {
      aggregate: vi.fn().mockResolvedValue({ _min: { date: null }, _max: { date: null } }),
    },
    transaction: {
      count: vi.fn(({ where }: { where: { categoryId?: unknown } }) =>
        Promise.resolve(where.categoryId === undefined ? TOTAL : FILED),
      ),
    },
    categoryRule: { count: vi.fn().mockResolvedValue(0) },
    category: { count: vi.fn().mockResolvedValue(0) },
    courseProgress: { findUnique: vi.fn().mockResolvedValue(null) },
    lifeEvent: { count: vi.fn().mockResolvedValue(0) },
    goal: { count: vi.fn().mockResolvedValue(0) },
  };
  return new AchievementsService(prisma as never);
}

describe('the share of filed operations, at 79.6 %', () => {
  it('really separates the two roundings, or this file proves nothing', () => {
    expect((FILED / TOTAL) * 100).toBeCloseTo(79.6, 10);
    expect(Math.round((FILED / TOTAL) * 100)).toBe(80);
    expect(categorizedShare({ categorized: FILED, total: TOTAL })).toBe(79);
  });

  it('gives the same verdict on the insights and on the progression screen', async () => {
    const card = (await insights().build('u1', 'fr')).cards.find((c) => c.id === 'completeness');
    const badge = (await achievements().build('u1')).tiers
      .flatMap((t) => t.achievements)
      .find((a) => a.key === 'categorized_80')!;

    // The card no longer announces a target the badge withholds.
    expect(card!.value).toBe('79\u202f%');
    expect(badge.current).toBe(79);
    expect(badge.target).toBe(80);
    expect(badge.done).toBe(false);
    expect(Number(card!.value.replace(/\D/g, ''))).toBeLessThan(badge.target!);
  });

  /**
   * The other end, and the reason the rounding goes down rather than up: a completeness
   * figure reading "100 %" while four operations are still unfiled is the one thing this
   * card must never say.
   */
  it('says a hundred percent only when everything is filed', () => {
    expect(categorizedShare({ categorized: 996, total: 1000 })).toBe(99);
    expect(categorizedShare({ categorized: 1000, total: 1000 })).toBe(100);
    expect(categorizedShare({ categorized: 0, total: 0 })).toBe(0);
  });
});

describe('categorizedShare', () => {
  it('floors the exact share, never a float one below it', () => {
    expect(categorizedShare({ categorized: 57, total: 100 })).toBe(57);
    for (let total = 1; total <= 500; total++)
      for (let categorized = 0; categorized <= total; categorized++)
        expect(categorizedShare({ categorized, total })).toBe(
          Number((BigInt(categorized) * 100n) / BigInt(total)),
        );
  });
});
