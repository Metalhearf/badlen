import { describe, expect, it } from 'vitest';
import { PAYROLL_RATES, payrollBreakdown, type PayrollLineKey } from './payroll.js';

/**
 * The gross-to-net schedule, checked against a model nobody here wrote.
 *
 * The Urssaf publishes its own payroll model as free software (`modele-social`, on the
 * `publicodes` engine) behind a public API with no key. Every figure below was read from
 * it, case by case, and then reproduced by `payrollBreakdown` from the published rates
 * alone. That makes this a cross-check and not a tautology: a rate mistyped in
 * `payroll.ts` cannot agree with an answer computed somewhere else by someone else.
 *
 * The call that produced each one, for whoever re-runs them the day a rate moves:
 *
 *     curl -s -X POST https://mon-entreprise.urssaf.fr/api/v1/evaluate \
 *       -H 'Content-Type: application/json' -d '{
 *         "expressions": ["salarié . rémunération . net . à payer avant impôt"],
 *         "situation": {
 *           "salarié . contrat": "'"'"'CDI'"'"'",
 *           "salarié . rémunération . brut": "3000 €/mois",
 *           "salarié . cotisations . prévoyances . santé . montant": "0 €/mois"
 *         }}'
 *
 * The agreement is exact to the last binary digit, not to the cent, which is why the
 * expectations below are written to four decimals and compared with `toBeCloseTo(…, 10)`.
 * That precision is the assertion: it is what says the two models are the same arithmetic
 * rather than two approximations that happen to round alike. Rounding each line to the
 * cent before summing — which a payslip does, and which is the obvious implementation —
 * moves the 5 000 EUR case by one cent and the 10 000 EUR one by two, and this test is
 * what would catch somebody making that change.
 *
 * A failure here names a figure, not a defect: read which case moved, open the Urssaf's
 * model at the same case, and the line that disagrees is the rate that changed on
 * 1 January.
 */

/** Everything the Urssaf's defaults assume, so the two models are asked the same question. */
const NO_HEALTH_COVER = { healthCoverEmployee: null, healthCoverEmployer: null };

const net = (gross: number, executive: boolean, extra = {}) =>
  payrollBreakdown({ monthlyGross: gross, executive, ...NO_HEALTH_COVER, ...extra }).netBeforeTax;

describe('payrollBreakdown against the Urssaf model', () => {
  /**
   * The benchmark this tool was designed around: 3 000 EUR gross, non-cadre, no health
   * cover. The Urssaf answers 2 374.7925; a reader sees 2 374.79 EUR.
   */
  it('lands on the official answer for the 3 000 EUR non-cadre case', () => {
    expect(net(3_000, false)).toBeCloseTo(2_374.7925, 10);
  });

  it('lands on it for a salary wholly inside tranche 1', () => {
    expect(net(2_000, false)).toBeCloseTo(1_583.195, 10);
  });

  /**
   * A cadre, so two lines a non-cadre has not: the APEC, and — the one that is easy to
   * miss — the employer's 1.5 % death cover on tranche A, which the employee never pays
   * and which the CSG is charged on all the same. Leaving it out puts this case 5.83 EUR
   * a month too high, and the one below by exactly the same amount, since it is a share
   * of tranche 1 and tranche 1 is full in both.
   */
  it('lands on it for a cadre spanning both tranches', () => {
    expect(net(5_000, true)).toBeCloseTo(3_955.800725, 10);
    expect(net(10_000, true)).toBeCloseTo(7_965.088225, 10);
  });

  /**
   * A cadre under the ceiling, where tranche A is the salary and not the ceiling: the
   * death cover is 1.5 % of 3 000 and not of 4 005, so the gap with a non-cadre is 5.09
   * here and 5.83 in the two cases above. A schedule charging the cover on the ceiling
   * whatever the salary agrees with the Urssaf on those two and not on this one.
   */
  it('charges the death cover on the salary while it is under the ceiling', () => {
    expect(net(3_000, true)).toBeCloseTo(2_369.7075, 10);
  });

  /**
   * Past four annual ceilings the 1.75 % abatement stops and the CSG is charged on the
   * whole salary; past four monthly ones the APEC's own base stops. Both bends are in
   * these two cases, and the second is also past the eighth ceiling where the
   * Agirc-Arrco tranches end.
   */
  it('lands on it where the abatement and the APEC base run out', () => {
    expect(net(20_000, true)).toBeCloseTo(15_977.862375, 10);
    expect(net(40_000, true)).toBeCloseTo(32_770.718375, 10);
  });

  /**
   * Company health cover, 40 EUR a month split in half — the Urssaf's own default. The
   * reader loses their own 20 EUR, and 1.94 EUR more: 9.7 % of the employer's 20, which
   * enters the CSG base with no abatement. The second half is the whole reason this
   * calculator asks for both shares instead of one.
   */
  it('charges the employee for the employer half of the health cover too', () => {
    const covered = payrollBreakdown({
      monthlyGross: 3_000,
      executive: false,
      healthCoverEmployee: 20,
      healthCoverEmployer: 20,
    });
    expect(covered.netBeforeTax).toBeCloseTo(2_352.8525, 10);
    expect(net(3_000, false) - covered.netBeforeTax).toBeCloseTo(21.94, 10);
  });

  /** The régime local: one line at 1.30 % of the whole gross, and nothing else moves. */
  it('adds the Alsace-Moselle health line', () => {
    expect(net(3_000, false, { alsaceMoselle: true })).toBeCloseTo(2_335.7925, 10);
    expect(net(3_000, false) - net(3_000, false, { alsaceMoselle: true })).toBeCloseTo(39, 10);
  });
});

describe('payrollBreakdown', () => {
  const amount = (b: ReturnType<typeof payrollBreakdown>, key: PayrollLineKey) =>
    b.lines.find((l) => l.key === key)?.amount ?? NaN;

  /** The breakdown has to add up, or the column of lines on screen is decoration. */
  it('sums its own lines to the gap between gross and net', () => {
    for (const gross of [1_200, 3_000, 4_005, 4_006, 9_000, 33_000]) {
      for (const executive of [false, true]) {
        const b = payrollBreakdown({ monthlyGross: gross, executive });
        const summed = b.lines.reduce((s, l) => s + l.amount, 0);
        expect(summed).toBeCloseTo(b.employeeContributions, 10);
        expect(b.monthlyGross - summed).toBeCloseTo(b.netBeforeTax, 10);
      }
    }
  });

  /**
   * The one non-obvious fact of French payroll, and the reason the screen draws a curve
   * at all: the share taken is nearly flat. It bends by less than a point across the whole
   * range the curve covers, so there is no cliff where earning more pays less.
   */
  it('keeps the contribution rate within a point across the drawn range', () => {
    const rates = [1_500, 3_000, 5_000, 10_000, 32_040].map(
      (g) => payrollBreakdown({ monthlyGross: g, executive: false }).contributionRatePct,
    );
    expect(Math.max(...rates) - Math.min(...rates)).toBeLessThan(1);
    for (const r of rates) expect(r).toBeGreaterThan(19);
  });

  /**
   * The CET is owed by an employee who passes the ceiling, and by no one else. Stated as
   * a threshold rather than a rate on a tranche, because that is how the contribution is
   * written: a salary exactly at the ceiling owes nothing.
   */
  it('starts the CET one cent above the ceiling and not at it', () => {
    expect(amount(payrollBreakdown({ monthlyGross: 4_005, executive: false }), 'cet')).toBe(0);
    expect(
      amount(payrollBreakdown({ monthlyGross: 4_005.01, executive: false }), 'cet'),
    ).toBeGreaterThan(0);
  });

  /**
   * Part time moves the ceiling and not the salary: the tranche 1 of a half-time contract
   * ends at half a ceiling, so a 3 000 EUR salary wholly inside tranche 1 at full time
   * straddles both tranches at half time.
   *
   * And it leaves the reader slightly better off, which is worth stating because it is the
   * opposite of what the word "ceiling" suggests. Tranche 1 costs 10.91 % (6.90 + 3.15 +
   * 0.86) and tranche 2 costs 9.72 % (8.64 + 1.08), so every euro that crosses the ceiling
   * is 1.19 % cheaper; the CET switches on at the same moment and takes 0.14 % of the lot
   * back. The assertion is that arithmetic rather than a direction, since the direction
   * itself flips with the amount moved.
   */
  it('prorates the ceiling for a part time, and nothing else', () => {
    const full = payrollBreakdown({ monthlyGross: 3_000, executive: false });
    const half = payrollBreakdown({ monthlyGross: 3_000, executive: false, workingTimePct: 50 });
    expect(half.monthlyCeiling).toBe(PAYROLL_RATES.pmss / 2);
    expect(half.tranche1).toBe(PAYROLL_RATES.pmss / 2);
    expect(half.tranche2).toBeCloseTo(3_000 - PAYROLL_RATES.pmss / 2, 10);

    const moved = full.tranche1 - half.tranche1;
    expect(full.employeeContributions - half.employeeContributions).toBeCloseTo(
      moved * 0.0119 - 3_000 * 0.0014,
      10,
    );
    // The CSG is charged on the salary, which the quotité does not touch.
    expect(half.csgBase).toBeCloseTo(full.csgBase, 10);
  });

  /**
   * The withholding is applied or it is not; it is never estimated. `null` in, `null` out,
   * so the screen has something to refuse to print rather than a zero to print.
   */
  it('answers nothing for the tax when no rate was given', () => {
    expect(payrollBreakdown({ monthlyGross: 3_000, executive: false }).netAfterTax).toBeNull();
    const taxed = payrollBreakdown({
      monthlyGross: 3_000,
      executive: false,
      withholdingPct: 7.5,
    });
    expect(taxed.netAfterTax).toBeCloseTo(2_374.7925 * 0.925, 10);
  });

  /** Every keystroke recomputes, and an emptied field is an ordinary state. */
  it('answers zeros for an empty or negative gross rather than throwing', () => {
    for (const gross of [0, -500]) {
      const b = payrollBreakdown({ monthlyGross: gross, executive: true });
      expect(b.netBeforeTax).toBe(0);
      expect(b.employeeContributions).toBe(0);
      expect(b.contributionRatePct).toBe(0);
    }
  });

  /**
   * The lines a reform emptied are present and at zero. They left a reader's payslip in
   * 2018 and their silent absence is the question the screen exists to answer.
   */
  it('keeps the emptied lines in the breakdown at zero', () => {
    const b = payrollBreakdown({ monthlyGross: 3_000, executive: false });
    expect(b.lines.map((l) => l.key)).toContain('sickness');
    expect(b.lines.map((l) => l.key)).toContain('unemployment');
    expect(amount(b, 'sickness')).toBe(0);
    expect(amount(b, 'unemployment')).toBe(0);
  });

  /**
   * The employer's charges are listed apart from the lines, because adding them in would
   * stop the column summing to the total while still being the reason the total moved.
   */
  it('lists what the employer pays into the CSG base without deducting it', () => {
    const b = payrollBreakdown({ monthlyGross: 5_000, executive: true, healthCoverEmployer: 20 });
    expect(b.employerCharges.map((c) => c.key)).toEqual(['executiveDeathCover', 'healthCover']);
    expect(b.employerCharges[0]!.amount).toBeCloseTo(60.075, 10);
    // 0.9825 x 5 000 + 60.075 + 20: both of them in the base.
    expect(b.csgBase).toBeCloseTo(4_992.575, 10);
    // And neither of them deducted: what the 80.075 EUR of employer money costs this
    // reader is the 9.7 % of CSG-CRDS charged on it, and not a cent of the money itself.
    // The APEC beside it is the only other thing a non-cadre does not pay.
    const charged = b.employerCharges.reduce((sum, c) => sum + c.amount, 0);
    expect(net(5_000, false) - b.netBeforeTax).toBeCloseTo(charged * 0.097 + 5_000 * 0.00024, 10);
  });

  /** A non-cadre has neither of the two lines that tell the statuses apart. */
  it('gives a non-cadre no APEC and no death cover', () => {
    const b = payrollBreakdown({ monthlyGross: 5_000, executive: false });
    expect(amount(b, 'apec')).toBe(0);
    expect(b.employerCharges).toEqual([]);
    // The whole of the gap between the two statuses, at 5 000 EUR: 5.83 EUR of CSG-CRDS on
    // the death cover, and 1.20 EUR of APEC.
    expect(b.netBeforeTax - net(5_000, true)).toBeCloseTo(60.075 * 0.097 + 5_000 * 0.00024, 10);
  });

  /** Past the eighth ceiling the tranches stop, which the screen reads to stop its curve. */
  it('says when the gross has passed the tranches this schedule carries', () => {
    const top = PAYROLL_RATES.pmss * PAYROLL_RATES.tranche2Ceilings;
    expect(payrollBreakdown({ monthlyGross: top, executive: true }).overTrancheCeiling).toBe(false);
    expect(payrollBreakdown({ monthlyGross: top + 1, executive: true }).overTrancheCeiling).toBe(
      true,
    );
  });
});

/**
 * The rates themselves, where a typo would be invisible: each of these is a published
 * figure, and the arithmetic that produced it is restated so the two cannot drift.
 */
describe('PAYROLL_RATES', () => {
  it('derives the Agirc-Arrco rates from the contractual rate and the taux d appel', () => {
    // Chiffr'Agirc-Arrco 2026: 6.20 % on tranche 1, employee's 40 % share, x 127 %.
    expect(PAYROLL_RATES.supplementaryT1Pct).toBeCloseTo(Math.round(2.48 * 1.27 * 100) / 100, 10);
    expect(PAYROLL_RATES.supplementaryT2Pct).toBeCloseTo(Math.round(6.8 * 1.27 * 100) / 100, 10);
  });

  it('carries a monthly ceiling that is the annual one over twelve', () => {
    expect(PAYROLL_RATES.pmss).toBe(PAYROLL_RATES.pass / 12);
  });
});
