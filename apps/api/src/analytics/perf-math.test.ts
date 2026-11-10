import { describe, it, expect } from 'vitest';
import { annualTable, datedFlows, derivedMeasures, monthGrid, type PerfMonth } from './perf-math';

/**
 * The arithmetic of the performance page, called the way its second caller calls it.
 *
 * `analytics.service.test.ts` and its two siblings already hold these formulas through the
 * service, on a Prisma double. What is new here is that the formulas are reachable without
 * one: `tools/demo-series.mjs` hands this module month ends and lots it built from
 * `demo-model.ts`, with no database, no Nest container and no clock. So these cases hand it
 * the same plain shapes and check the composition the entry point makes of them -- the part
 * no caller can see from outside and every caller depends on.
 */

/** A month end of a book that holds one line, at the invested value given. */
function month(iso: string, invested: number, flows: { contrib: number; weighted: number }) {
  return {
    date: new Date(`${iso}T00:00:00Z`),
    monthKey: iso.slice(0, 7),
    net: invested,
    invested,
    contrib: flows.contrib,
    weightedContrib: flows.weighted,
  } satisfies PerfMonth;
}

function lot(date: string, amount: number, side: 'buy' | 'sell' = 'buy') {
  return {
    accountId: 'acc',
    assetId: 'a1',
    date: new Date(`${date}T00:00:00Z`),
    side,
    quantity: { toString: () => '1' },
    amount: { toString: () => String(amount) },
    fees: null,
  };
}

function point(iso: string, invested: number) {
  return { date: new Date(`${iso}T00:00:00Z`), net: invested, invested };
}

describe('datedFlows', () => {
  it('weighs a purchase by the share of its month it stays invested', () => {
    // 1 January of a 31-day month: thirty of the thirty-one days are spent invested.
    const flows = datedFlows([lot('2025-01-01', 10_000)], new Set(['a1']));
    expect(flows.total).toBe(10_000);
    expect(flows.byMonth.get('2025-01')).toBe(10_000);
    const [, jan] = monthGrid([point('2024-12-31', 0), point('2025-01-31', 10_000)], flows);
    expect(jan?.weightedContrib).toBeCloseTo(10_000 * (30 / 31), 6);
  });

  it('weighs the last day of a month at nothing', () => {
    const flows = datedFlows([lot('2025-01-31', 10_000)], new Set(['a1']));
    const [, jan] = monthGrid([point('2024-12-31', 0), point('2025-01-31', 10_000)], flows);
    expect(jan?.weightedContrib).toBe(0);
  });

  it('weighs the running month over the days since the previous point, not the whole month', () => {
    // Bought the day before today's point: one of the ten days elapsed in November.
    const flows = datedFlows([lot('2026-11-09', 10_000)], new Set(['a1']));
    const months = monthGrid([point('2026-10-31', 10_000), point('2026-11-10', 20_100)], flows);
    expect(months[1]?.weightedContrib).toBeCloseTo(1_000, 6);
    expect(derivedMeasures(months, flows, 20_100, 2).returns[1]).toBeCloseTo(100 / 11_000, 9);
  });

  it('counts a sale as money out and keeps the year running total', () => {
    const flows = datedFlows(
      [lot('2025-01-10', 10_000), lot('2025-06-10', 4_000, 'sell')],
      new Set(['a1']),
    );
    expect(flows.total).toBe(6_000);
    expect(flows.byYear.get(2025)).toBe(6_000);
  });

  it('ignores a lot of a security the book no longer holds', () => {
    // Its value is in no month end, so its money-in would be a gain over nothing.
    expect(datedFlows([lot('2025-01-10', 10_000)], new Set()).total).toBe(0);
  });
});

describe('derivedMeasures', () => {
  /*
    A book that opens empty, takes 10 000 € on the first day of January and is worth 10 500 €
    at the end of February. Every figure below is the chain written out by hand:
    r(Jan) = (10 000 - 0 - 10 000) / (0 + 10 000 x 30/31) = 0
    r(Feb) = (10 500 - 10 000 - 0) / 10 000 = 0,05
  */
  const months = [
    month('2024-12-31', 0, { contrib: 0, weighted: 0 }),
    month('2025-01-31', 10_000, { contrib: 10_000, weighted: 10_000 * (30 / 31) }),
    month('2025-02-28', 10_500, { contrib: 0, weighted: 0 }),
  ];
  const flows = datedFlows([lot('2025-01-01', 10_000)], new Set(['a1']));

  it('chains the monthly returns and annualizes them over the days they span', () => {
    const m = derivedMeasures(months, flows, 10_500, 2);
    expect(m.returns).toEqual([null, 0, 0.05]);
    expect(m.firstContribIdx).toBe(1);
    // 1,05 over the 59 days from 31 December to 28 February, raised to a year.
    expect(m.ttwr).toBeCloseTo((1.05 ** (365 / 59) - 1) * 100, 2);
  });

  it('measures the Sharpe against the two sides as computed, not as printed', () => {
    const m = derivedMeasures(months, flows, 10_500, 2);
    const twr = (1.05 ** (365 / 59) - 1) * 100;
    const vol = Math.sqrt(((0 - 0.025) ** 2 + (0.05 - 0.025) ** 2) / 1) * Math.sqrt(12) * 100;
    expect(m.volatility).toBeCloseTo(vol, 2);
    expect(m.sharpe).toBeCloseTo((twr - 2) / vol, 2);
    // The rate is the caller's, and the ratio has to move with it.
    expect(derivedMeasures(months, flows, 10_500, 6).sharpe).toBeCloseTo((twr - 6) / vol, 2);
  });

  it('answers a book with no purchase at all with nothing rather than with zeros', () => {
    const m = derivedMeasures(months, datedFlows([], new Set()), 10_500, 2);
    expect(m.firstContribIdx).toBe(-1);
    expect(m.returns).toEqual([null, null, null]);
    expect(m).toMatchObject({ tri: null, ttwr: null, volatility: null, sharpe: null });
  });

  it('leaves the dispersion unmeasured while fewer than two whole months are closed', () => {
    const short = months.slice(0, 2);
    expect(derivedMeasures(short, flows, 10_000, 2).volatility).toBeNull();
  });
});

describe('annualTable', () => {
  it('tells a market gain from the money the household paid in', () => {
    // 10 000 € paid in over a year that ends at 11 000 €: a thousand of it is the market.
    const [row] = annualTable(
      [
        month('2025-01-31', 0, { contrib: 0, weighted: 0 }),
        month('2025-12-31', 11_000, { contrib: 0, weighted: 0 }),
      ],
      new Map([[2025, 10_000]]),
      true,
    );
    expect(row).toMatchObject({ year: 2025, gainEur: 1_000, apports: 10_000 });
  });

  it('does not take the opening purchase off its first year a second time', () => {
    // History opens on the purchase: 10 000 € bought and held, 11 000 € at the year's end.
    const flows = datedFlows([lot('2023-03-15', 10_000)], new Set(['a1']));
    const months = monthGrid(
      [point('2023-03-15', 10_000), point('2023-12-31', 11_000), point('2024-12-31', 11_500)],
      flows,
    );
    const [first, second] = annualTable(months, flows.byYear, true);
    expect(first).toMatchObject({ year: 2023, perfPct: 10, gainEur: 1_000, apports: 0 });
    expect(second).toMatchObject({ year: 2024, perfPct: 4.55, gainEur: 500, apports: 0 });
  });

  it('books nothing as a gain when the lots cannot date the money-in', () => {
    const [row] = annualTable(
      [month('2025-12-31', 11_000, { contrib: 0, weighted: 0 })],
      new Map(),
      false,
    );
    expect(row).toMatchObject({ gainEur: null, apports: null, perfPct: null });
  });
});
