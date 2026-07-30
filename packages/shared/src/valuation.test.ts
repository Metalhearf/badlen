import { describe, it, expect } from 'vitest';
import { computeNetWorth, computeAllocation, splitAllocation } from './valuation.js';
import { dedupKey } from './canonical.js';

describe('computeNetWorth', () => {
  it('sums assets and subtracts liabilities', () => {
    const nw = computeNetWorth([
      { assetClass: 'cash', valueEur: '5000' },
      { assetClass: 'equities', valueEur: '10000' },
      { assetClass: 'crypto', valueEur: '2000' },
      { assetClass: 'other', valueEur: '3000', liability: true },
    ]);
    expect(nw.gross).toBe('17000');
    expect(nw.liabilities).toBe('3000');
    expect(nw.net).toBe('14000');
  });

  // Regression, defect C: an overdrawn current account is not a loan, so nothing
  // flags it, and it used to be added to gross assets as a negative amount.
  it('counts a red non-loan balance as a debt, not as a negative asset', () => {
    const nw = computeNetWorth([
      { assetClass: 'real_estate', valueEur: '240000' },
      { assetClass: 'cash', valueEur: '-1200' },
      { assetClass: 'real_estate', valueEur: '123323.87', liability: true },
    ]);
    expect(nw.gross).toBe('240000');
    expect(nw.liabilities).toBe('124523.87');
    // Net worth is what it always was: the overdraft is subtracted either way.
    expect(nw.net).toBe('115476.13');
  });
});

describe('computeAllocation', () => {
  it('buckets by asset class and computes percentages, sorted desc', () => {
    const slices = computeAllocation([
      { assetClass: 'cash', valueEur: '2500' },
      { assetClass: 'equities', valueEur: '5000' },
      { assetClass: 'equities', valueEur: '2500' },
    ]);
    expect(slices[0]).toMatchObject({ assetClass: 'equities', valueEur: '7500', pct: 75 });
    expect(slices[1]).toMatchObject({ assetClass: 'cash', valueEur: '2500', pct: 25 });
  });

  it('excludes liabilities from allocation', () => {
    const slices = computeAllocation([
      { assetClass: 'cash', valueEur: '1000' },
      { assetClass: 'other', valueEur: '500', liability: true },
    ]);
    expect(slices).toHaveLength(1);
    expect(slices[0]!.pct).toBe(100);
  });

  // Regression, defect C: this exact shape returned real_estate 100.5 % next to
  // cash -0.5 %, which a ring cannot draw and which read as "101 %" on two tiles.
  it('never returns a share outside 0-100 when a balance is in the red', () => {
    const slices = computeAllocation([
      { assetClass: 'real_estate', valueEur: '240000' },
      { assetClass: 'cash', valueEur: '-1200' },
      { assetClass: 'real_estate', valueEur: '123323.87', liability: true },
    ]);
    expect(slices).toHaveLength(1);
    expect(slices[0]).toMatchObject({ assetClass: 'real_estate', pct: 100 });
    for (const s of slices) {
      expect(s.pct).toBeGreaterThanOrEqual(0);
      expect(s.pct).toBeLessThanOrEqual(100);
    }
  });
});

describe('splitAllocation', () => {
  it('shares assets over gross assets and sums to 100', () => {
    const split = splitAllocation([
      { key: 'a', valueEur: '7500' },
      { key: 'b', valueEur: '2500' },
    ]);
    expect(split.grossAssets).toBe('10000');
    expect(split.assets.map((s) => [s.key, s.pct])).toEqual([
      ['a', 75],
      ['b', 25],
    ]);
    expect(split.assets.reduce((s, x) => s + x.pct, 0)).toBe(100);
    expect(split.overdrawn).toEqual([]);
  });

  // Defect C, the visible half: the ring used to filter the overdraft out and the
  // account disappeared from the screen. It is now reported, out of the ring.
  it('keeps a red non-loan balance out of the ring but still reports it', () => {
    const split = splitAllocation([
      { key: 'immobilier', valueEur: '240000' },
      { key: 'courant', valueEur: '-1200' },
      { key: 'passif', valueEur: '-123323.87', liability: true },
    ]);
    expect(split.grossAssets).toBe('240000');
    expect(split.assets).toEqual([{ key: 'immobilier', valueEur: '240000', pct: 100 }]);
    expect(split.overdrawn).toEqual([{ key: 'courant', valueEur: '-1200', pct: -0.5 }]);
  });

  it('groups repeated keys and drops loans from both sides', () => {
    const split = splitAllocation([
      { key: 'cash', valueEur: '1000' },
      { key: 'cash', valueEur: '500' },
      { key: 'cash', valueEur: '-2000', liability: true },
    ]);
    expect(split.grossAssets).toBe('1500');
    expect(split.assets).toEqual([{ key: 'cash', valueEur: '1500', pct: 100 }]);
    expect(split.overdrawn).toEqual([]);
  });

  it('returns zero shares rather than dividing by zero when there is no asset', () => {
    const split = splitAllocation([{ key: 'courant', valueEur: '-40' }]);
    expect(split.grossAssets).toBe('0');
    expect(split.assets).toEqual([]);
    expect(split.overdrawn).toEqual([{ key: 'courant', valueEur: '-40', pct: 0 }]);
  });
});

describe('dedupKey', () => {
  it('normalises label whitespace/case and amount trailing zeros', () => {
    expect(dedupKey({ date: '2026-07-01', amount: '-12.50', label: '  Café   DU coin ' })).toBe(
      '2026-07-01|-12.5|café du coin',
    );
    // Same operation, different amount formatting -> identical hash.
    expect(dedupKey({ date: '2026-07-01', amount: '-12.5', label: 'Café du coin' })).toBe(
      dedupKey({ date: '2026-07-01', amount: '-12.50', label: 'Café du coin' }),
    );
  });
});
