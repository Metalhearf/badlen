// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { AccountRow } from '../../lib/accounts';
import { accountsAsAssets, totalsOf } from './assets';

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
