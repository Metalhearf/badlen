import { describe, it, expect } from 'vitest';
import { archivedShare, computeNetWorth, computeAllocation, splitAllocation } from './valuation.js';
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

// Edge cases of the two aggregates every euro on screen goes through. They pin
// the current answers, including the ones nobody wrote a rule for: a zero
// balance, an empty account list, a portfolio that is only debt, and the cent
// that a float would lose.
describe('computeNetWorth: cas limites', () => {
  it('returns three zeros on an empty portfolio rather than throwing', () => {
    expect(computeNetWorth([])).toEqual({ gross: '0', liabilities: '0', net: '0' });
  });

  it('leaves a zero balance out of gross without turning it into a debt', () => {
    const nw = computeNetWorth([
      { assetClass: 'cash', valueEur: '0' },
      { assetClass: 'cash', valueEur: '1000' },
    ]);
    expect(nw).toEqual({ gross: '1000', liabilities: '0', net: '1000' });
  });

  it('reports a negative net worth when there is only debt', () => {
    const nw = computeNetWorth([{ assetClass: 'other', valueEur: '1000', liability: true }]);
    expect(nw).toEqual({ gross: '0', liabilities: '1000', net: '-1000' });
  });

  // A loan is stored as a positive outstanding amount, but an importer may hand
  // it over already signed. Both spellings must weigh the same.
  it('reads a debt the same whichever sign it arrives with', () => {
    const positive = computeNetWorth([{ assetClass: 'other', valueEur: '1000', liability: true }]);
    const negative = computeNetWorth([{ assetClass: 'other', valueEur: '-1000', liability: true }]);
    expect(negative).toEqual(positive);
  });

  // 0.1 + 0.2 is 0.30000000000000004 in floats, and the sum of a hundred cents
  // drifts off the euro. Decimal is what keeps the total exact.
  it('adds cents exactly, where a float would drift', () => {
    expect(
      computeNetWorth([
        { assetClass: 'cash', valueEur: '0.1' },
        { assetClass: 'cash', valueEur: '0.2' },
      ]).net,
    ).toBe('0.3');
    const hundredCents = Array.from({ length: 100 }, () => ({
      assetClass: 'cash' as const,
      valueEur: '0.01',
    }));
    expect(computeNetWorth(hundredCents).net).toBe('1');
  });

  it('subtracts a debt from an asset to the cent', () => {
    const nw = computeNetWorth([
      { assetClass: 'real_estate', valueEur: '240000.01' },
      { assetClass: 'other', valueEur: '123323.87', liability: true },
    ]);
    expect(nw.net).toBe('116676.14');
  });
});

describe('splitAllocation: cas limites', () => {
  it('returns an empty split with a zero denominator on no items', () => {
    expect(splitAllocation([])).toEqual({ grossAssets: '0', assets: [], overdrawn: [] });
  });

  // Neither an asset (not strictly positive) nor overdrawn (not negative): a
  // closed account at zero must not draw a 0 % slice nor a red line.
  it('drops a zero balance from both sides of the split', () => {
    const split = splitAllocation([
      { key: 'clos', valueEur: '0' },
      { key: 'livret', valueEur: '100' },
    ]);
    expect(split.assets).toEqual([{ key: 'livret', valueEur: '100', pct: 100 }]);
    expect(split.overdrawn).toEqual([]);
  });

  // Loans are excluded whichever sign they carry: the ring never drew them.
  it('drops a loan from both sides even when stored as a positive amount', () => {
    const split = splitAllocation([
      { key: 'pret', valueEur: '500', liability: true },
      { key: 'livret', valueEur: '100' },
    ]);
    expect(split.grossAssets).toBe('100');
    expect(split.assets).toEqual([{ key: 'livret', valueEur: '100', pct: 100 }]);
    expect(split.overdrawn).toEqual([]);
  });

  it('sums repeated red lines of the same key into one negative share', () => {
    const split = splitAllocation([
      { key: 'immobilier', valueEur: '10000' },
      { key: 'courant', valueEur: '-300' },
      { key: 'courant', valueEur: '-200' },
    ]);
    expect(split.overdrawn).toEqual([{ key: 'courant', valueEur: '-500', pct: -5 }]);
  });

  it('sorts the reds by how deep they are, worst first', () => {
    const split = splitAllocation([
      { key: 'immobilier', valueEur: '10000' },
      { key: 'courant', valueEur: '-100' },
      { key: 'joint', valueEur: '-900' },
    ]);
    expect(split.overdrawn.map((s) => s.key)).toEqual(['joint', 'courant']);
  });

  // Three equal thirds: no percentage is exact, but they still add up to the
  // whole ring rather than to 99.99.
  it('splits three equal thirds back into a full 100 %', () => {
    const split = splitAllocation([
      { key: 'a', valueEur: '10000' },
      { key: 'b', valueEur: '10000' },
      { key: 'c', valueEur: '10000' },
    ]);
    for (const s of split.assets) expect(s.pct).toBeCloseTo(100 / 3, 10);
    expect(split.assets.reduce((sum, s) => sum + s.pct, 0)).toBeCloseTo(100, 10);
  });

  // The cent is the unit of the app: a share of 0.01 out of 10 000 is a real
  // 0.0001 %, not a rounded-away zero.
  it('keeps a one-cent line visible in the split', () => {
    const split = splitAllocation([
      { key: 'gros', valueEur: '10000' },
      { key: 'centime', valueEur: '0.01' },
    ]);
    expect(split.grossAssets).toBe('10000.01');
    expect(split.assets[1]).toMatchObject({ key: 'centime', valueEur: '0.01' });
    expect(split.assets[1]!.pct).toBeCloseTo(0.0001, 8);
  });

  // Numbers are an accepted input type, and 0.1 + 0.2 must still be 0.3.
  it('accepts numbers as well as strings without float drift', () => {
    const split = splitAllocation([
      { key: 'a', valueEur: 0.1 },
      { key: 'a', valueEur: 0.2 },
    ]);
    expect(split.assets).toEqual([{ key: 'a', valueEur: '0.3', pct: 100 }]);
  });
});

/**
 * The share of a total that answers for no visible row. Archiving keeps the value
 * counted, on purpose; what this measures is the part the reader cannot add up by
 * hand from what is on screen.
 */
describe('archivedShare', () => {
  const acc = (archived: boolean, valueEur: string) => ({ archived, valueEur });

  it('says nothing when nothing is archived', () => {
    expect(archivedShare([acc(false, '1000'), acc(false, '2000')])).toBeNull();
  });

  it('says nothing about an empty set', () => {
    expect(archivedShare([])).toBeNull();
  });

  it('counts only the archived accounts and sums them to the cent', () => {
    expect(archivedShare([acc(false, '1000'), acc(true, '250.55'), acc(true, '99.45')])).toEqual({
      count: 2,
      net: '350',
      gross: '350',
    });
  });

  // An archived loan is subtracted from net worth and absent from gross assets,
  // exactly like a live one. Naming its amount under the gross figure would
  // describe a share that number does not contain.
  it('keeps an archived debt out of the gross share and in the net one', () => {
    expect(archivedShare([acc(true, '5000'), acc(true, '-2000')])).toEqual({
      count: 2,
      net: '3000',
      gross: '5000',
    });
  });

  // Two cents that a float would turn into 0.30000000000000004.
  it('sums without float drift', () => {
    expect(archivedShare([acc(true, '0.1'), acc(true, '0.2')])?.net).toBe('0.3');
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
