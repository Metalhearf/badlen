import { describe, it, expect } from 'vitest';
import {
  apportionPercents,
  archivedShare,
  computeNetWorth,
  computeAllocation,
  shareOfWealth,
  splitAllocation,
} from './valuation.js';
import { batchDedupKeys, dedupKey } from './canonical.js';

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

  // An overdrawn current account is not a loan, so nothing flags it: without the rule
  // in `isAsset` it lands inside gross assets as a negative amount.
  it('counts a red non-loan balance as a debt, not as a negative asset', () => {
    const nw = computeNetWorth([
      { assetClass: 'real_estate', valueEur: '240000' },
      { assetClass: 'cash', valueEur: '-1200' },
      { assetClass: 'real_estate', valueEur: '123323.87', liability: true },
    ]);
    expect(nw.gross).toBe('240000');
    expect(nw.liabilities).toBe('124523.87');
    // Net worth is the same under either rule: the overdraft is subtracted either way.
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

  // Count the red balance as an asset and this exact shape returns real_estate 100.5 %
  // next to cash -0.5 %, which a ring cannot draw and which reads as "101 %" on two
  // tiles.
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

  // The visible half: filtering the overdraft out of the ring drops the account off the
  // screen altogether. It is reported instead, beside the ring rather than inside it.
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
 * A column of shares a reader can add up.
 *
 * Every case here is written as the arithmetic it stands for, next to what plain
 * rounding answers, because the point of the rule is precisely the difference between
 * the two. The exact shares come first, so no assertion below rests on a division this
 * file did not do itself.
 */
describe('apportionPercents', () => {
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 1e9) / 1e9;
  const plain = (xs: number[], d = 1) => xs.map((x) => Math.round(x * 10 ** d) / 10 ** d);

  /**
   * The shape the rule exists for: four shares, each of them six tenths of a tenth or
   * more short of the figure above it, so every one of the four is rounded up. Exact at
   * two decimals, so every figure below can be checked by hand.
   */
  const RING = [48.36, 31.06, 14.98, 5.6];

  it('is the case that was found: four shares that round to a hundred and one tenth', () => {
    expect(sum(RING)).toBe(100);
    expect(sum(plain(RING))).toBe(100.1); // 48.4 + 31.1 + 15 + 5.6, the defect
    expect(sum(apportionPercents(RING))).toBe(100);
  });

  it('moves exactly one share, and by exactly one tenth', () => {
    const shown = apportionPercents(RING);
    const moved = shown.map((v, i) => v - plain(RING)[i]!).filter((d) => Math.abs(d) > 1e-9);
    expect(moved).toHaveLength(1);
    expect(moved[0]!).toBeCloseTo(-0.1, 9);
    // And it is the share plain rounding had to invent the most to push up: of the two
    // that were six tenths of a tenth short, the smaller one gives its tenth back.
    expect(shown).toEqual([48.4, 31, 15, 5.6]);
  });

  it('leaves a column that already totals a hundred exactly alone', () => {
    expect(apportionPercents([50, 25, 12.5, 12.5])).toEqual([50, 25, 12.5, 12.5]);
  });

  /**
   * Three thirds: plain rounding gives 33.3 three times and loses a tenth. One of the
   * three gets it back, which is what an assembly does with a seat it cannot split.
   * Which one is the tie-break's business, and the last test here pins that it is not
   * the order the shares arrived in.
   */
  it('hands the leftover tenths to the shares that were cut the most', () => {
    const thirds = [100 / 3, 100 / 3, 100 / 3];
    expect(sum(plain(thirds))).toBe(99.9);
    expect(apportionPercents(thirds)).toEqual([33.4, 33.3, 33.3]);
    expect(sum(apportionPercents(thirds))).toBe(100);
  });

  it('adds up to its own total when the shares are only part of a whole', () => {
    // A ring filtered to one category: three shares of 62 %, not of a hundred.
    const part = [30.04, 20.03, 11.94];
    expect(sum(apportionPercents(part))).toBe(62);
  });

  it('works at whatever precision the screen shows', () => {
    expect(sum(apportionPercents(RING, 0))).toBe(100);
    expect(sum(apportionPercents(RING, 2))).toBe(100);
    expect(apportionPercents(RING, 2)).toEqual(RING); // already exact at two decimals
  });

  it('never moves a figure by more than the rounding it replaces', () => {
    const shares = [41.666666, 33.333333, 16.666667, 8.333334];
    const shown = apportionPercents(shares);
    for (const [i, v] of shown.entries()) expect(Math.abs(v - shares[i]!)).toBeLessThan(0.1);
    expect(sum(shown)).toBe(100);
  });

  it('keeps the answer the same however the shares are ordered', () => {
    const forward = apportionPercents([25.05, 25.05, 25.05, 24.85]);
    const backward = apportionPercents([24.85, 25.05, 25.05, 25.05]);
    expect(sum(forward)).toBe(100);
    expect(sum(backward)).toBe(100);
    expect([...forward].sort()).toEqual([...backward].sort());
  });

  it('leaves a negative share alone: it is not part of the hundred', () => {
    // An overdrawn balance keeps its own rounding, and the drawn shares are
    // apportioned without it (which is what the ring legend does).
    expect(apportionPercents([80.06, 20.02, -0.08])).toEqual(plain([80.06, 20.02, -0.08]));
  });

  it('has nothing to apportion in an empty list', () => {
    expect(apportionPercents([])).toEqual([]);
  });

  it('does not invent a figure out of one that is not a number', () => {
    expect(apportionPercents([Number.NaN, 50])).toEqual([Number.NaN, 50]);
    expect(apportionPercents([Number.POSITIVE_INFINITY, 50])[1]).toBe(50);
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
    });
  });

  // An archived loan is subtracted from the total exactly like a live one, so the
  // share carries the debt with its sign rather than dropping it.
  it('subtracts an archived debt from the share', () => {
    expect(archivedShare([acc(true, '5000'), acc(true, '-2000')])).toEqual({
      count: 2,
      net: '3000',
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

/**
 * The July BoursoBank statement, which is the case this function exists for: two card
 * payments to NUAGEBOX.COM for 12.36 EUR on the 30th, identical down to the label. The
 * printed balance proves both are real (49638.00 - 1524.42 + 3998.25 = 52111.83, which
 * only adds up counting the two), and an identity made of date, amount and label cannot
 * name them apart, so without the rank the import keeps one and the account reads 12.36
 * EUR above the bank.
 */
describe('batchDedupKeys', () => {
  const nuagebox = { date: '2026-07-30', amount: '-12.36', label: 'CARTE 26/07/26 NUAGEBOX.COM' };
  const bare = '2026-07-30|-12.36|carte 26/07/26 nuagebox.com';

  it('names an identical repeat apart, leaving the first line its bare key', () => {
    expect(batchDedupKeys([nuagebox, nuagebox])).toEqual([bare, `dup2:${bare}`]);
    // The first one is what `dedupKey` alone would have said, so every row and every
    // gravestone written before the rank existed still answers to its own name.
    expect(batchDedupKeys([nuagebox])).toEqual([dedupKey(nuagebox)]);
  });

  it('counts each fingerprint on its own, and keeps counting past two', () => {
    const cafe = { date: '2026-07-30', amount: '-3.20', label: 'Café' };
    expect(batchDedupKeys([nuagebox, cafe, nuagebox, cafe, nuagebox])).toEqual([
      bare,
      dedupKey(cafe),
      `dup2:${bare}`,
      `dup2:${dedupKey(cafe)}`,
      `dup3:${bare}`,
    ]);
  });

  /**
   * The property that makes a re-import safe, and the reason the rank is computed here
   * rather than supplied by whoever read the statement: it depends on the batch and on
   * nothing else. Two lines that are indistinguishable cannot be reordered in any way
   * that matters, so the same statement always yields the same set of names, and the
   * unique index catches every one of them on the second pass.
   */
  it('yields the same set of names whatever order the batch arrives in', () => {
    const releve = [
      { date: '2026-07-02', amount: '3998.25', label: 'VIR SALAIRE' },
      nuagebox,
      { date: '2026-07-15', amount: '-1524.42', label: 'PRLV LOYER' },
      nuagebox,
    ];
    const shuffled = [releve[3]!, releve[2]!, releve[1]!, releve[0]!];
    expect(batchDedupKeys(shuffled).sort()).toEqual(batchDedupKeys(releve).sort());
  });

  /**
   * A label can hold anything a bank prints, including something that looks like a rank.
   * The prefix cannot be confused with one: a bare key always opens on a `YYYY-MM-DD`
   * date, so no label ever produces a key that starts with `dupN:`.
   */
  it('cannot be imitated by a label that spells a rank out', () => {
    const impostor = { date: '2026-07-30', amount: '-12.36', label: 'dup2:CARTE NUAGEBOX' };
    const [first, second] = batchDedupKeys([impostor, nuagebox, nuagebox]);
    expect(first!.startsWith('2026-07-30|')).toBe(true);
    expect(new Set([first, second, `dup2:${bare}`]).size).toBe(3);
  });

  it('has nothing to rank in an empty batch', () => {
    expect(batchDedupKeys([])).toEqual([]);
  });
});

/**
 * The reading side of the split, which is what keeps a second denominator from growing
 * in a caller: the share is divided once, here it is only looked up.
 */
describe('shareOfWealth', () => {
  const book = computeAllocation([
    { assetClass: 'equities', valueEur: '380000' },
    { assetClass: 'cash', valueEur: '20000' },
    { assetClass: 'real_estate', valueEur: '180000', liability: true },
  ]);

  it('rend la part que la répartition a déjà calculée', () => {
    expect(shareOfWealth(book, 'cash')).toBe(5);
    expect(shareOfWealth(book, 'equities')).toBe(95);
  });

  it('ne divise pas par le patrimoine net, que la dette rabaisse', () => {
    // 20 000 sur 220 000 nets, ce que les appelants calculaient: 9,09 %.
    expect(shareOfWealth(book, 'cash')).not.toBeCloseTo(9.09, 2);
  });

  it('répond zéro pour une classe que le livre ne détient pas', () => {
    expect(shareOfWealth(book, 'crypto')).toBe(0);
    expect(shareOfWealth([], 'cash')).toBe(0);
  });
});
