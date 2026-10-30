// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, it, expect } from 'vitest';
import {
  AGE_BUMP_FROM,
  deriveProfile,
  riskBand,
  targetWhy,
  type ProfileData,
  type Situation,
} from './profile';

/**
 * The emergency-fund target and everything reading it. The derived formula is pinned
 * first: the override added below must replace that figure without disturbing how it is
 * computed when nobody sets one.
 */
const data = (over: Partial<ProfileData> = {}): ProfileData => ({
  risk: { score: 50, byClass: [] },
  monthlyExpenses: 2_000,
  loanMonthly: 0,
  situation: null,
  ...over,
});

const sit = (over: Partial<Situation> = {}): Situation => ({ pro: 'cdi', ...over });

describe('deriveProfile: the derived target', () => {
  // The scale starts at three months on the steadiest situation, which is the floor: three
  // is the point the course calls covered rather than exposed.
  it('starts from the scale of the profession', () => {
    expect(deriveProfile(data(), sit({ pro: 'cdi' })).targetMonths).toBe(3);
    // Six months for a short contract, which is the figure French financial advice states.
    expect(deriveProfile(data(), sit({ pro: 'cdd' })).targetMonths).toBe(6);
    expect(deriveProfile(data(), sit({ pro: 'interim' })).targetMonths).toBe(6);
    expect(deriveProfile(data(), sit({ pro: 'independant' })).targetMonths).toBe(7);
    expect(deriveProfile(data(), sit({ pro: 'sans_emploi' })).targetMonths).toBe(8);
    // An unknown profession falls back on the 'autre' scale.
    expect(deriveProfile(data(), sit({ pro: 'astronaute' })).targetMonths).toBe(4);
  });

  it('adds a month for an owner, half per dependent, one past the age threshold', () => {
    expect(deriveProfile(data(), sit({ owner: true })).targetMonths).toBe(4);
    // 3 + 2 x 0,5 = 4
    expect(deriveProfile(data(), sit({ dependents: 2 })).targetMonths).toBe(4);
    // Dependents are capped, so they add half a month each up to that cap, then round.
    expect(deriveProfile(data(), sit({ dependents: 10 })).targetMonths).toBe(5);
    expect(deriveProfile(data(), sit({ birthDate: '1960-01-01' })).targetMonths).toBe(4);
  });

  /**
   * The age threshold is read by two places, the formula that adds the month and the
   * sentence that explains it. This reads both at the exact age of the constant and a year
   * before, so a threshold moved in one of the two reddens here rather than leaving the tile
   * crediting an age that adds nothing.
   */
  it('produces and explains the age month at the same threshold', () => {
    const annee = new Date().getUTCFullYear();
    const nee = (age: number) => `${annee - age}-01-01`;
    const dit = (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;

    const pile = sit({ birthDate: nee(AGE_BUMP_FROM) });
    const avant = sit({ birthDate: nee(AGE_BUMP_FROM - 1) });

    expect(deriveProfile(data(), pile).derivedMonths).toBe(4);
    expect(deriveProfile(data(), avant).derivedMonths).toBe(3);

    const derivee = { age: AGE_BUMP_FROM, targetIsCustom: false };
    expect(targetWhy(dit, pile, derivee)).toContain('emergencyFund.whyAge');
    expect(targetWhy(dit, avant, { ...derivee, age: AGE_BUMP_FROM - 1 })).not.toContain(
      'emergencyFund.whyAge',
    );
  });

  /** The sentence names the age, so it is handed it: no locale writes it out again. */
  it('hands the sentence its age rather than letting it write one', () => {
    const recu: Array<Record<string, unknown> | undefined> = [];
    const dit = (key: string, params?: Record<string, unknown>) => {
      if (key === 'emergencyFund.whyAge') recu.push(params);
      return key;
    };
    const annee = new Date().getUTCFullYear();
    targetWhy(dit, sit({ birthDate: `${annee - AGE_BUMP_FROM}-01-01` }), {
      age: AGE_BUMP_FROM,
      targetIsCustom: false,
    });
    expect(recu).toEqual([{ age: AGE_BUMP_FROM }]);
  });

  it('does not announce a custom target when the target is derived', () => {
    expect(deriveProfile(data(), sit()).targetIsCustom).toBe(false);
  });

  /**
   * A reader who stated no employment status is not an 'autre' either. The scale falls
   * back on that baseline for the number, which is the prudent four months, but the
   * sentence under the tile says the status is missing rather than quoting one back.
   */
  it('names a missing status as missing, never as "autre"', () => {
    const dit = (key: string) => key;
    const empty: Situation = {};

    expect(deriveProfile(data(), empty).derivedMonths).toBe(4);
    expect(targetWhy(dit, empty, { age: null, targetIsCustom: false })).toContain(
      'emergencyFund.whyNoPro',
    );
    expect(targetWhy(dit, empty, { age: null, targetIsCustom: false })).not.toContain(
      'situation.pro',
    );
    // And a stated 'autre' still says so: the two answers are not the same answer.
    expect(targetWhy(dit, sit({ pro: 'autre' }), { age: null, targetIsCustom: false })).toContain(
      'situation.pro.autre',
    );
  });
});

describe('deriveProfile: the target the reader set', () => {
  it('replaces the derived target rather than correcting it', () => {
    const derivee = deriveProfile(data(), sit({ pro: 'cdi', owner: true }));
    expect(derivee.targetMonths).toBe(4);

    const forcee = deriveProfile(data(), sit({ pro: 'cdi', owner: true, targetMonthsOverride: 9 }));
    expect(forcee.targetMonths).toBe(9);
    expect(forcee.targetIsCustom).toBe(true);
  });

  /**
   * The cushion form shows the estimate beside the field that replaces it, so the derived
   * value has to survive the reader's own arriving. One calculation produces both, and
   * nothing else in the application restates that scale.
   */
  it("keeps the derived value beside the reader's own", () => {
    const forcee = deriveProfile(data(), sit({ pro: 'cdi', owner: true, targetMonthsOverride: 9 }));
    expect(forcee.derivedMonths).toBe(4);
    expect(forcee.targetMonths).toBe(9);

    const derivee = deriveProfile(data(), sit({ pro: 'cdi', owner: true }));
    expect(derivee.derivedMonths).toBe(4);
    expect(derivee.targetMonths).toBe(4);
  });

  it('rounds a fractional value the way the derived target does', () => {
    expect(deriveProfile(data(), sit({ targetMonthsOverride: 6.4 })).targetMonths).toBe(6);
    expect(deriveProfile(data(), sit({ targetMonthsOverride: 6.5 })).targetMonths).toBe(7);
  });

  it('ignores a null or negative value and falls back to the derived target', () => {
    // The cushion slider goes down to zero and GET /profile does not carry that zero
    // through. The function does not lean on that guard either, since zero would mean "no
    // cushion is needed", which nothing may assert.
    for (const v of [0, -3]) {
      const p = deriveProfile(data(), sit({ pro: 'cdi', targetMonthsOverride: v }));
      expect(p.targetMonths).toBe(3);
      expect(p.targetIsCustom).toBe(false);
    }
  });

  it('leaves the rest of the profile alone', () => {
    const p = deriveProfile(
      data({ loanMonthly: 500 }),
      sit({ salary: 3_000, fixedExpenses: 1_500, targetMonthsOverride: 3 }),
    );
    // monthlyNeed = fixed expenses + loan instalments. The cushion form opens on it, and
    // nothing divides money by it.
    expect(p.monthlyNeed).toBe(2_000);
    // 500 / 3 000: the debt ratio does not depend on the target.
    expect(p.debtRatio).toBeCloseTo(16.667, 2);
  });
});

/**
 * The colour of a risk band is a measurement and not a mark.
 *
 * `--positive` and `--negative` on two of the four would say in colour that Équilibré is
 * good and Offensif is bad, which the product does not claim. `risk.info` says so in as
 * many words, and a warning contradicted by a green and a red three lines away is worth
 * nothing. The four follow the order of `RISK_WEIGHT` on the API side, in the asset-class
 * colours the legend under the tile already uses.
 *
 * The test reads tokens rather than hex: the palettes live in `index.css`, and a value
 * copied here stops being the real one at the first change of theme.
 */
describe('the colours of the risk bands', () => {
  const BANDS = [10, 40, 60, 90].map(riskBand);

  it('carry no verdict', () => {
    for (const band of BANDS) {
      expect(band.color).not.toContain('--positive');
      expect(band.color).not.toContain('--negative');
    }
  });

  it('follow the exposure ramp, from cash to crypto', () => {
    expect(BANDS.map((b) => b.key)).toEqual(['cautious', 'balanced', 'dynamic', 'aggressive']);
    expect(BANDS.map((b) => b.color)).toEqual([
      'var(--c-cash)',
      'var(--c-bonds)',
      'var(--c-equities)',
      'var(--c-crypto)',
    ]);
  });
});
