import { describe, it, expect } from 'vitest';
import { computeNetWorth, computeAllocation } from './valuation.js';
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
