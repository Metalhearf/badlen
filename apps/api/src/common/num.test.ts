import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { round2 } from './num';

/**
 * The one rounding rule, and the half cent it turns on.
 *
 * Four roundings stood side by side before this, three of them called `round2`, and two of
 * the four answered different figures for the same input. The float one, which seventeen
 * amounts of the fees page went through, was the wrong of the two: it multiplies by a
 * hundred first, and the double behind a three-decimal value ending in 5 is a hair under
 * it, so the multiplication keeps it under and the rounding goes down.
 *
 * It is not a hypothetical input. A line worth 402 EUR carrying a 0.25% ongoing charge
 * costs 1.005 a year, and the fees page printed 1,00 for it.
 */
describe('a figure rounded to the two decimals a response states', () => {
  it('rounds a half cent away from zero, which the float rule did not', () => {
    expect(round2(new Decimal('1.005'))).toBe(1.01);
    expect(round2(new Decimal('-1.005'))).toBe(-1.01);
    // What the float rule answered for the same three: a cent short each time.
    expect(Math.round(1.005 * 100) / 100).toBe(1);
    expect(round2(new Decimal('8.575'))).toBe(8.58);
    expect(Math.round(8.575 * 100) / 100).toBe(8.57);
  });

  it('reads the value and not a double of it', () => {
    // 402 EUR at 0.25% a year, the way the fees page works it out.
    expect(round2(new Decimal('402').mul('0.25').div(100))).toBe(1.01);
    // An amount is a Decimal end to end, and the seventeen amounts of the fees page
    // called `toNumber()` on the way in: the rounding then saw a double and answered the
    // double's figure, a cent short.
    const exact = new Decimal('402').mul('0.25').div(100);
    expect(Math.round(exact.toNumber() * 100) / 100).toBe(1);
  });

  it('takes a number too, for the ratios that are floats in their own right', () => {
    expect(round2(0.5333010587150908 * 100)).toBe(53.33);
    expect(round2(-0.004)).toBe(-0);
    expect(round2(0)).toBe(0);
  });
});
