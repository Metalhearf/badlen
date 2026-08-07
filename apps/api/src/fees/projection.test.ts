// @vitest-environment node
// Arithmetic only: nothing here renders, so nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { projectOngoingCharges } from './projection';

/**
 * The one rule the fees page and the Analyse tab of the accounts screen both read.
 *
 * What is pinned here is the shape of the answer rather than any one screen's use of
 * it: which lines are in the base, what the average is an average of, and the fact that
 * the curve ends exactly on the figure printed beside it. The fees page's own suite
 * covers the same rule through the whole response it builds; this file is what keeps
 * the two callers from having to agree by coincidence.
 */
describe('projectOngoingCharges', () => {
  it('weighs each rate by the value it is charged on', () => {
    const r = projectOngoingCharges([
      { value: 10000, ter: 0.2 },
      { value: 30000, ter: 0.1 },
    ]);
    // (10000*0.2 + 30000*0.1) / 40000 = 0.125, shown rounded
    expect(r.avgTer).toBe(0.13);
    expect(r.ratedValue.toNumber()).toBe(40000);
    // ...and projected at the unrounded rate: 40000 * 0.125 % * 20
    expect(r.projected.amount).toBe(1000);
  });

  it('leaves a line with no price out of the base and out of the average', () => {
    const r = projectOngoingCharges([
      { value: 10000, ter: 0.5 },
      { value: null, ter: 3 },
    ]);
    expect(r.investedValue.toNumber()).toBe(10000);
    expect(r.avgTer).toBe(0.5);
  });

  it('charges every invested euro at the average, including undeclared lines', () => {
    const r = projectOngoingCharges([
      { value: 10000, ter: 0.1 },
      { value: 30000, ter: null },
    ]);
    expect(r.ratedValue.toNumber()).toBe(10000);
    expect(r.investedValue.toNumber()).toBe(40000);
    // 40000 at 0.1 % for twenty years, not 10000 at 0.1 % and 30000 at nothing.
    expect(r.projected).toEqual({ years: 20, ter: 0.1, amount: 800 });
  });

  it('falls back to a stated rate only when nothing declares one', () => {
    const r = projectOngoingCharges([{ value: 40000, ter: null }]);
    expect(r.avgTer).toBeNull();
    expect(r.projected).toEqual({ years: 20, ter: 0.2, amount: 1600 });
  });

  it('draws a curve that ends on the figure it is drawn beside', () => {
    const r = projectOngoingCharges([{ value: 50000, ter: 0.4 }]);
    expect(r.costCurve).toHaveLength(r.projected.years + 1);
    expect(r.costCurve[0]).toEqual({ year: 0, cost: 0 });
    expect(r.costCurve.at(-1)).toEqual({ year: 20, cost: r.projected.amount });
    expect(r.costCurve[1]).toEqual({ year: 1, cost: 200 });
  });

  it('answers zero on an empty scope rather than refusing to answer', () => {
    const r = projectOngoingCharges([]);
    expect(r.avgTer).toBeNull();
    expect(r.investedValue.toNumber()).toBe(0);
    expect(r.projected.amount).toBe(0);
    expect(r.costCurve.every((p) => p.cost === 0)).toBe(true);
  });
});
