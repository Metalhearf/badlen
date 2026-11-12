import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { stubElementRect } from '../../test/rect';
import type { LoanRow } from '../../lib/realEstate';

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;

const { LoanBlock } = await import('./LoanBlock');

// A phone's card: the plot is what is left of 320px once the 48px amount axis is drawn.
stubElementRect(320, 200);

const points = Array.from({ length: 26 }, (_, i) => ({
  date: `${2015 + i}-01-01`,
  balance: 200_000 - i * 8_000,
  principalCum: i * 8_000,
  interestCum: i * 3_000,
}));

const loan: LoanRow = {
  accountId: 'l1',
  name: 'Loan',
  archived: false,
  remainingBalance: 120_000,
  balanceAsOf: '2026-01-01',
  originalPrincipal: 200_000,
  ratePct: 2,
  termMonths: 300,
  startDate: '2015-01-01',
  schedule: {
    payoffDate: '2040-01-01',
    monthlyPayment: 900,
    monthsElapsed: 132,
    monthsRemaining: 168,
    modelledBalance: 120_000,
    paidPrincipal: 80_000,
    paidInterest: 30_000,
    totalInterest: 75_000,
    progressPct: 40,
    currentPrincipal: 600,
    currentInterest: 300,
    points,
  },
};

describe('the two schedule charts on a narrow card', () => {
  it('paint only the years their axis has room for', () => {
    const { container } = render(<LoanBlock loan={loan} />);
    const charts = [...container.querySelectorAll('.recharts-wrapper')];
    expect(charts).toHaveLength(2);
    for (const chart of charts) {
      const years = [...chart.querySelectorAll('.recharts-cartesian-axis-tick-value')].filter(
        (tick) => /^\d{4}$/.test(tick.textContent ?? ''),
      );
      expect(years.length).toBeGreaterThan(0);
      // A year at the axis' 11px is about 28px wide: more than eight cannot sit side by side.
      expect(years.length).toBeLessThanOrEqual(8);
    }
  });
});
