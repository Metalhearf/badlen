// @vitest-environment node
// Nothing here renders.
import { describe, expect, it, vi } from 'vitest';
import { emptyDatabase } from '../common/test-db';
import { ScopeAnalysisService } from './scope-analysis.service';
import type { PositionsService } from '../positions/positions.service';

const pos = (over: Record<string, unknown>) => ({
  id: 'h1',
  accountId: 'a1',
  accountName: 'PEA',
  accountType: 'pea',
  name: 'Fund',
  kind: 'etf',
  value: 10000,
  ter: null,
  ...over,
});

/**
 * The lines the reader holds, the security each one is on, and what the composition
 * source says about each security. The service reaches the sources through
 * `PositionsService.compositionForAsset`, so that is what the double answers: this file
 * is about the weighing, and the cache and its week are the positions service's own.
 */
async function makeService(
  positions: Record<string, unknown>[],
  assetOfHolding: Record<string, string>,
  compositions: Record<string, { sectors: { key: string; pct: number }[]; fetchedAt: string }>,
) {
  const compositionForAsset = vi.fn((asset: { id: string }) =>
    Promise.resolve(compositions[asset.id] ?? null),
  );
  const positionsService = {
    computeForUser: () => Promise.resolve({ positions }),
    compositionForAsset,
  } as unknown as PositionsService;
  const { db, seed } = await emptyDatabase();
  await seed('User', [{ id: 'u', email: 'u@example.test', username: 'u', passwordHash: 'x' }]);
  await seed('Account', [{ id: 'a1', userId: 'u', name: 'PEA', type: 'pea' }]);
  await seed(
    'Asset',
    [...new Set(Object.values(assetOfHolding))].map((id) => ({
      id,
      userId: 'u',
      kind: 'etf',
      ticker: 'X',
      name: id,
    })),
  );
  await seed(
    'Holding',
    Object.entries(assetOfHolding).map(([id, assetId]) => ({
      id,
      accountId: 'a1',
      assetId,
      quantity: '1',
    })),
  );
  return {
    service: new ScopeAnalysisService(db, positionsService),
    compositionForAsset,
  };
}

const world = () => ({
  'world-etf': {
    sectors: [
      { key: 'technology', pct: 30 },
      { key: 'financial_services', pct: 20 },
      { key: 'industrials', pct: 50 },
    ],
    fetchedAt: '2026-08-01T00:00:00.000Z',
  },
  'tech-etf': {
    sectors: [{ key: 'technology', pct: 100 }],
    fetchedAt: '2026-07-20T00:00:00.000Z',
  },
});

describe('ScopeAnalysisService: what a scope costs', () => {
  it('reads the fee projection over the scope, not over the portfolio', async () => {
    const { service } = await makeService(
      [
        pos({ id: 'h1', accountType: 'pea', value: 10000, ter: 0.2 }),
        // A securities account is in the same category, so it is weighed with the PEA.
        pos({ id: 'h2', accountType: 'cto', value: 30000, ter: 0.1 }),
        // A passbook is not, and nor is its balance.
        pos({ id: 'h3', accountType: 'savings', kind: 'stock', value: 99999, ter: 5 }),
      ],
      {},
      {},
    );
    const r = await service.forCategory('u', 'investissement');
    expect(r.investedValue).toBe(40000);
    expect(r.avgTer).toBe(0.13);
    expect(r.projected.amount).toBe(1000);
  });

  it('says a scope holds lines none of which carry any of this', async () => {
    const { service } = await makeService(
      [
        pos({ id: 'h1', accountType: 'crypto_wallet', kind: 'crypto', value: 600 }),
        pos({ id: 'h2', accountType: 'crypto_wallet', kind: 'crypto', value: 400 }),
      ],
      {},
      {},
    );
    const r = await service.forCategory('u', 'crypto');
    // Two lines held and none of them a fund: the tab has a different sentence for
    // that than for a category holding nothing at all, so both counts have to differ.
    expect(r.heldLines).toBe(2);
    expect(r.investedLines).toBe(0);
    expect(r.investedValue).toBe(0);
    expect(r.sectors).toEqual([]);
  });

  it('answers an empty scope without asking the source anything', async () => {
    const { service, compositionForAsset } = await makeService([], {}, {});
    const r = await service.forCategory('u', 'livret');
    expect(r.heldLines).toBe(0);
    expect(r.sectorCoverage).toBe(0);
    expect(compositionForAsset).not.toHaveBeenCalled();
  });
});

describe('ScopeAnalysisService: what a scope is made of', () => {
  it('weighs each fund by its value and adds the sectors they share', async () => {
    const { service } = await makeService(
      [pos({ id: 'h1', value: 30000 }), pos({ id: 'h2', accountType: 'cto', value: 10000 })],
      { h1: 'world-etf', h2: 'tech-etf' },
      world(),
    );
    const r = await service.forCategory('u', 'investissement');
    // 30 % of 30 000 plus 100 % of 10 000, over 40 000: technology is 47.5 %, and it
    // leads the industrials that led the larger fund on its own.
    expect(r.sectors).toEqual([
      { key: 'technology', pct: 47.5 },
      { key: 'industrials', pct: 37.5 },
      { key: 'financial_services', pct: 15 },
    ]);
    expect(r.sectorCoverage).toBe(100);
    // The oldest fetch, because that is how old the weakest part of the answer is.
    expect(r.sectorsAsOf).toBe('2026-07-20T00:00:00.000Z');
  });

  it('renormalises a fund whose own weights do not add up to a hundred', async () => {
    const { service } = await makeService(
      [pos({ id: 'h1', value: 10000 })],
      { h1: 'rounded' },
      {
        rounded: {
          // What the source really returns: two decimals each, adding to 99.9.
          sectors: [
            { key: 'technology', pct: 33.3 },
            { key: 'healthcare', pct: 66.6 },
          ],
          fetchedAt: '2026-08-01T00:00:00.000Z',
        },
      },
    );
    const r = await service.forCategory('u', 'investissement');
    expect(r.sectors.reduce((s, x) => s + x.pct, 0)).toBe(100);
    expect(r.sectorCoverageValue).toBe(10000);
  });

  it('leaves a line the source knows nothing about out of the shares, and measures it', async () => {
    const { service } = await makeService(
      [
        pos({ id: 'h1', value: 30000 }),
        // A share held directly: no breakdown anywhere, and no invented one either.
        pos({ id: 'h2', kind: 'stock', value: 10000 }),
      ],
      { h1: 'world-etf', h2: 'lonely-share' },
      world(),
    );
    const r = await service.forCategory('u', 'investissement');
    expect(r.investedValue).toBe(40000);
    expect(r.sectorCoverageValue).toBe(30000);
    expect(r.sectorCoverage).toBe(75);
    // The shares are shares of the covered part, and say so by adding up to 100.
    expect(r.sectors).toEqual([
      { key: 'industrials', pct: 50 },
      { key: 'technology', pct: 30 },
      { key: 'financial_services', pct: 20 },
    ]);
  });

  it('asks about one security once, however many lines hold it', async () => {
    const { service, compositionForAsset } = await makeService(
      [pos({ id: 'h1', value: 30000 }), pos({ id: 'h2', accountType: 'cto', value: 10000 })],
      { h1: 'world-etf', h2: 'world-etf' },
      world(),
    );
    const r = await service.forCategory('u', 'investissement');
    expect(compositionForAsset).toHaveBeenCalledTimes(1);
    expect(r.sectorCoverageValue).toBe(40000);
  });

  it('skips a line worth nothing rather than spending a lookup on it', async () => {
    const { service, compositionForAsset } = await makeService(
      [pos({ id: 'h1', value: 10000 }), pos({ id: 'h2', value: null })],
      { h1: 'tech-etf', h2: 'world-etf' },
      world(),
    );
    await service.forCategory('u', 'investissement');
    expect(compositionForAsset).toHaveBeenCalledTimes(1);
  });
});
