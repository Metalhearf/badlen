import { describe, expect, it } from 'vitest';
import { historyValuer, priceSeriesOf } from './history-valuation';

describe('historyValuer', () => {
  it('walks many unpriced lines in time linear in the lines', () => {
    const day = (i: number) => Date.UTC(2020, 0, 1 + i);
    const holdings = Array.from({ length: 1000 }, (_, i) => ({
      accountId: 'a',
      assetId: `nopx${i}`,
      quantity: '1',
      entryDate: new Date(day(0)),
      createdAt: new Date(day(0)),
      worthlessAt: null,
    }));
    const prices = Array.from({ length: 500 }, (_, i) => ({
      assetId: 'priced',
      date: new Date(day(i)),
      price: '1',
    }));
    const valueDay = historyValuer({
      holdings,
      balances: [],
      prices: priceSeriesOf(prices),
      lots: [],
    });
    const started = performance.now();
    let last;
    for (let i = 0; i < 500; i++) last = valueDay(day(i));
    expect(performance.now() - started).toBeLessThan(3000);
    expect(last!.unpricedHoldings).toBe(1000);
    expect(last!.unpricedAssets).toHaveLength(1000);
  });
});
