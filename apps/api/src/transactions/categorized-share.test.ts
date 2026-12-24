// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { emptyDatabase } from '../common/test-db';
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

/** One reader holding `TOTAL` operations, `FILED` of them filed, read by both screens. */
async function world() {
  const { db, seed, sql } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'u1@example.test',
      username: 'u1',
      passwordHash: 'x',
      createdAt: new Date(Date.now() - 400 * 86_400_000),
    },
  ]);
  await seed('Account', [{ id: 'a1', userId: 'u1', name: 'Compte courant', type: 'checking' }]);
  await seed('Category', [{ id: 'c1', userId: 'u1', name: 'Alimentation' }]);
  // One statement: a thousand inserts one by one would be most of the test's time.
  await sql(
    `INSERT INTO "Transaction"
       ("id", "accountId", "date", "amount", "label", "searchText", "dedupHash", "categoryId")
     SELECT 't' || i, 'a1', TIMESTAMP '2026-01-01' + i * INTERVAL '1 hour', -1, 'achat ' || i,
            'achat ' || i, 't' || i, CASE WHEN i < ${FILED} THEN 'c1' END
     FROM generate_series(0, ${TOTAL - 1}) AS i`,
  );
  const valuation = {
    computeForUser: () =>
      Promise.resolve({
        netWorth: { gross: '10000.00', liabilities: '0.00', net: '10000.00' },
        allocation: [{ assetClass: 'cash', valueEur: '10000.00', pct: 100 }],
        accounts: [{ valueEur: '10000.00', gainAbs: null, gainPct: null }],
        pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
      }),
  };
  return {
    insights: new InsightsService(db, valuation as never),
    achievements: new AchievementsService(db),
  };
}

describe('the share of filed operations, at 79.6 %', () => {
  it('really separates the two roundings, or this file proves nothing', () => {
    expect((FILED / TOTAL) * 100).toBeCloseTo(79.6, 10);
    expect(Math.round((FILED / TOTAL) * 100)).toBe(80);
    expect(categorizedShare({ categorized: FILED, total: TOTAL })).toBe(79);
  });

  it('gives the same verdict on the insights and on the progression screen', async () => {
    const { insights, achievements } = await world();
    const card = (await insights.build('u1', 'fr')).cards.find((c) => c.id === 'completeness');
    const badge = (await achievements.build('u1')).tiers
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
