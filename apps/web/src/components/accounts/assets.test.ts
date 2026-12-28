// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { AccountRow } from '../../lib/accounts';
import { accountsAsAssets, totalsOf, type AssetRow } from './assets';

describe('the gain total of the accounts table', () => {
  it('rests on what the lines cost, not on the cash beside them', () => {
    // A line bought 9 000 and worth 11 000, beside 2 000 of cash: 2 000 gained on 9 000.
    const pea = {
      id: 'acc-1',
      name: 'PEA',
      type: 'pea',
      institution: null,
      assetClass: 'equity',
      valueEur: '13000.00',
      cashEur: '2000.00',
      gainAbs: '2000.00',
      gainPct: 22.22,
    } as unknown as AccountRow;
    const totals = totalsOf(accountsAsAssets([pea], 'investissement', new Map()));
    expect(totals.gainPct).toBeCloseTo(22.22, 2);
  });
});

/* Audit finding: the total read +2 620,60 € beside a red -0,34 %, a ratio taken over the two
   rows that had one while the euros summed all three. */
describe('the year-to-date total of the investment accounts', () => {
  const ytd = (ytdAbs: string, ytdPct: number | null, ytdBase: string | null) =>
    ({
      value: '10000.00',
      counted: true,
      gainAbs: null,
      gainPct: null,
      gainBase: null,
      ytdAbs,
      ytdPct,
      ytdBase,
    }) as unknown as AssetRow;

  it('prints no percentage when one of the rows summed has none', () => {
    const totals = totalsOf([
      ytd('2718.26', null, null),
      ytd('124.15', 0.73, '17000.00'),
      ytd('-221.81', -1.91, '11600.00'),
    ]);
    expect(totals.ytdAbs).toBe('2620.60');
    expect(totals.ytdPct).toBeNull();
  });

  it('keeps the percentage when every row summed carries one', () => {
    const totals = totalsOf([ytd('100.00', 10, '1000.00'), ytd('-50.00', -5, '1000.00')]);
    expect(totals.ytdPct).toBeCloseTo(2.5, 5);
  });
});
