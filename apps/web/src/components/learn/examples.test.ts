// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples';

/** An example's outputs for its defaults, with some inputs moved. */
const run = (kind: string, moved: Record<string, number> = {}) => {
  const def = EXAMPLES[kind]!;
  const v = { ...Object.fromEntries(def.inputs.map((i) => [i.key, i.value])), ...moved };
  return Object.fromEntries(def.outputs.map((o) => [o.key, o.of(v)]));
};

describe('the tax scales behind the examples', () => {
  it('reproduce the figures the lessons quote', () => {
    expect(run('incomeTax').tax).toBeCloseTo(5165.48, 2);
    expect(run('familyQuotient').tax).toBeCloseTo(8539.96, 2);
    expect(run('quotientSystem').saved).toBeCloseTo(2911.59, 2);
    expect(run('ifi').tax).toBe(3200);
    expect(run('inheritance').tax).toBeCloseTo(38194.35, 2);
    expect(run('lifeTransfer').tax).toBe(29500);
  });

  it('hold at their thresholds', () => {
    expect(run('ifi', { net: 1290000 }).tax).toBe(0);
    // The relief halves the tax at 1.3 million and fades out by 1.4.
    expect(run('ifi', { net: 1300000 }).tax).toBeCloseTo(1250, 6);
    expect(run('ifi', { net: 1399000 }).tax).toBeCloseTo(3180.5, 6);
    expect(run('inheritance', { share: 100000 }).tax).toBe(0);
    expect(run('incomeTax', { income: 11497 }).tax).toBe(0);
    expect(run('usufructScale', { age: 20 }).bare).toBe(10);
    expect(run('usufructScale', { age: 21 }).bare).toBe(20);
    expect(run('usufructScale', { age: 91 }).bare).toBe(90);
  });

  it('free a property gain of income tax at 22 years and of social levies at 30', () => {
    expect(run('propertyGain', { years: 21 }).income).toBeGreaterThan(0);
    expect(run('propertyGain', { years: 22 }).income).toBeCloseTo(0, 6);
    expect(run('propertyGain', { years: 29 }).social).toBeGreaterThan(0);
    expect(run('propertyGain', { years: 30 }).social).toBeCloseTo(0, 6);
  });
});

describe('the savings examples', () => {
  it('reproduce the timeline the savings-rate lesson quotes', () => {
    const years = (savings: number) => run('yearsToFreedom', { savings }).years!;
    expect([10, 20, 30, 50].map((s) => Math.round(years(s)))).toEqual([51, 37, 28, 17]);
  });

  it('split the savings between reserve and investment by how long the gap takes', () => {
    expect(run('refill', { held: 10000 }).share).toBe(100);
    expect(run('refill', { held: 8000 }).share).toBe(75);
    expect(run('refill').share).toBe(50);
    expect(run('refill').months).toBe(15);
  });

  it('never repay a revolving balance whose instalment does not cover the interest', () => {
    expect(run('revolving').months).toBeCloseTo(23.96, 2);
    expect(Number.isFinite(run('revolving', { payment: 10, balance: 10000 }).months)).toBe(false);
  });

  it('see a fall on close to half of monthly statements, and rarely over ten years', () => {
    expect(run('lookingDown').share).toBeCloseTo(45, 0);
    expect(run('lookingDown', { months: 120 }).share).toBeLessThan(10);
  });
});
