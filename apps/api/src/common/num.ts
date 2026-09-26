import { Decimal } from 'decimal.js';

/**
 * A figure rounded to the two decimals a response states, and the one rule for it.
 *
 * Four of these stood side by side, three of them called `round2`: this one rounded a
 * float with `Math.round(n * 100) / 100`, one in the operations list and one on the
 * positions page rounded through `Decimal`, and a fourth in the demonstration model
 * worked in cents. Two of the four answered different figures for the same input, which
 * is a difference this product cannot carry: `Math.round(1.005 * 100) / 100` is `1`,
 * because the double behind `1.005` is just under it and multiplying by a hundred keeps
 * it there, while rounding the decimal `1.005` gives `1.01`. Seventeen amounts of the
 * fees page went through the float one.
 *
 * So the rule is the decimal one, everywhere: half away from zero, at the precision the
 * figure is written in. It takes a `Decimal` as readily as a number, and an amount should
 * hand it one -- money is held in `Decimal` end to end, and `toNumber()` on the way in
 * throws away the exactness this is meant to preserve. A number is still accepted for the
 * quantities that are floats in their own right, the percentages and ratios the analytics
 * walk in double precision.
 */
export function round2(value: Decimal.Value): number {
  return Number(new Decimal(value).toFixed(2));
}
