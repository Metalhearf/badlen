import { describe, it, expect } from 'vitest';
import { EQUITY_REAL_RETURN_PCT, INFLATION_PCT, realToNominalPct } from './assumptions.js';

/**
 * Four tools of one screen answered the same question differently.
 *
 * "What does a long-term investment return?" and "how much does inflation eat?" each got
 * several answers across the simulators, and no screen said which figure the application
 * stands behind, because none of them knew the others existed.
 *
 * They all start from one real assumption now. The tools whose field is nominal do not
 * write a second figure by hand: they convert with `realToNominalPct`.
 *
 * This file holds the arithmetic of that: that the nominal/real conversion is the
 * course's, and that the real and nominal forms of the equity assumption stay two
 * spellings of one figure.
 */
describe("the simulators' default assumptions", () => {
  /**
   * The wealth simulator shows nominal returns and deflates them itself, so its equity
   * default is computed from the real assumption and never typed beside it: the round
   * trip below is what makes the two forms inseparable.
   */
  it('give the same real answer, whether the tool speaks nominal or real', () => {
    const deflate = (nominalPct: number) =>
      ((1 + nominalPct / 100) / (1 + INFLATION_PCT / 100) - 1) * 100;

    expect(deflate(realToNominalPct(EQUITY_REAL_RETURN_PCT))).toBeCloseTo(
      EQUITY_REAL_RETURN_PCT,
      6,
    );
  });

  /**
   * The course divides rather than subtracting: at 5 % real and 2 % inflation the nominal
   * is 7.1 % and not 7 %. A hand-typed figure would have been one or the other at random.
   */
  it('convert by dividing, as the course says', () => {
    expect(realToNominalPct(5)).toBe(7.1);
    expect(realToNominalPct(5)).not.toBe(7);
  });
});
