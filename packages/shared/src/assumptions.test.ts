import { describe, it, expect } from 'vitest';
import { EQUITY_REAL_RETURN_PCT, INFLATION_PCT, realToNominalPct } from './assumptions.js';

/**
 * The simulators all start from one real equity assumption; the nominal ones convert with
 * `realToNominalPct` rather than typing a second figure.
 */
describe("the simulators' default assumptions", () => {
  /** The wealth simulator deflates its nominal default; the round trip keeps them one figure. */
  it('give the same real answer, whether the tool speaks nominal or real', () => {
    const deflate = (nominalPct: number) =>
      ((1 + nominalPct / 100) / (1 + INFLATION_PCT / 100) - 1) * 100;

    expect(deflate(realToNominalPct(EQUITY_REAL_RETURN_PCT))).toBeCloseTo(
      EQUITY_REAL_RETURN_PCT,
      6,
    );
  });

  /** At 5 % real and 2 % inflation the nominal is 7.1 %, not 7 %. */
  it('convert by dividing, as the course says', () => {
    expect(realToNominalPct(5)).toBe(7.1);
    expect(realToNominalPct(5)).not.toBe(7);
  });
});
