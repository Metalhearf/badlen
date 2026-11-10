import { describe, expect, it } from 'vitest';
import { PAYROLL_RATES, payrollBreakdown, type PayrollLineKey } from './payroll.js';

/**
 * The gross-to-net schedule, checked against the Urssaf's own payroll model
 * (`modele-social`, on `publicodes`, public API, no key): every figure below was read
 * from it, then reproduced by `payrollBreakdown` from the published rates alone. The call,
 * for whoever re-runs them the day a rate moves:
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
 * Exact to the last binary digit, hence four decimals and `toBeCloseTo(…, 10)`: rounding
 * each line to the cent first, as a payslip does, moves the 5 000 EUR case by a cent and
 * the 10 000 EUR one by two. A failure names the case whose rate changed on 1 January.
 */

/** Everything the Urssaf's defaults assume, so the two models are asked the same question. */
const NO_HEALTH_COVER = { healthCoverEmployee: null, healthCoverEmployer: null };

const net = (gross: number, executive: boolean, extra = {}) =>
  payrollBreakdown({ monthlyGross: gross, executive, ...NO_HEALTH_COVER, ...extra }).netBeforeTax;

describe('payrollBreakdown against the Urssaf model', () => {
  /** The design benchmark: 3 000 EUR gross, non-cadre, no health cover. */
  it('lands on the official answer for the 3 000 EUR non-cadre case', () => {
    expect(net(3_000, false)).toBeCloseTo(2_374.7925, 10);
  });

  it('lands on it for a salary wholly inside tranche 1', () => {
    expect(net(2_000, false)).toBeCloseTo(1_583.195, 10);
  });

  /**
   * A cadre: the APEC, and the employer's 1.5 % death cover on tranche A, which the CSG is
   * charged on (5.83 EUR a month in both cases, tranche 1 being full).
   */
  it('lands on it for a cadre spanning both tranches', () => {
    expect(net(5_000, true)).toBeCloseTo(3_955.800725, 10);
    expect(net(10_000, true)).toBeCloseTo(7_965.088225, 10);
  });

  /**
   * Under the ceiling, tranche A is the salary: the cover is 1.5 % of 3 000, not of 4 005,
   * so the gap with a non-cadre is 5.09 here.
   */
  it('charges the death cover on the salary while it is under the ceiling', () => {
    expect(net(3_000, true)).toBeCloseTo(2_369.7075, 10);
  });

  /**
   * Past four annual ceilings the CSG abatement stops; past four monthly ones the APEC
   * base stops; the second case is also past the eighth ceiling.
   */
  it('lands on it where the abatement and the APEC base run out', () => {
    expect(net(20_000, true)).toBeCloseTo(15_977.862375, 10);
    expect(net(40_000, true)).toBeCloseTo(32_770.718375, 10);
  });

  /**
   * Health cover of 40 EUR split in half, the Urssaf's default: the reader loses their 20
   * and 1.94 more, 9.7 % of the employer's 20 in the CSG base.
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

  /** The share taken bends by less than a point across the drawn range: no cliff. */
  it('keeps the contribution rate within a point across the drawn range', () => {
    const rates = [1_500, 3_000, 5_000, 10_000, 32_040].map(
      (g) => payrollBreakdown({ monthlyGross: g, executive: false }).contributionRatePct,
    );
    expect(Math.max(...rates) - Math.min(...rates)).toBeLessThan(1);
    for (const r of rates) expect(r).toBeGreaterThan(19);
  });

  /** The CET is a threshold: a salary exactly at the ceiling owes nothing. */
  it('starts the CET one cent above the ceiling and not at it', () => {
    expect(amount(payrollBreakdown({ monthlyGross: 4_005, executive: false }), 'cet')).toBe(0);
    expect(
      amount(payrollBreakdown({ monthlyGross: 4_005.01, executive: false }), 'cet'),
    ).toBeGreaterThan(0);
  });

  /**
   * Part time moves the ceiling, not the salary, and leaves the reader slightly better
   * off: tranche 1 costs 10.91 % and tranche 2 9.72 %, so each euro crossing is 1.19 %
   * cheaper, less the CET's 0.14 % of the whole.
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

  /** The withholding is applied or not, never estimated: `null` in, `null` out. */
  it('answers nothing for the tax when no rate was given', () => {
    expect(payrollBreakdown({ monthlyGross: 3_000, executive: false }).netAfterTax).toBeNull();
    const taxed = payrollBreakdown({
      monthlyGross: 3_000,
      executive: false,
      withholdingPct: 7.5,
    });
    expect(taxed.netAfterTax).toBeCloseTo(2_190.27, 2);
  });

  /** The rate applies to the taxable net: the non-deductible CSG and CRDS, and the employer's health cover, are taxed too. */
  it('withholds on the taxable net, not on the net before tax', () => {
    const b = payrollBreakdown({
      monthlyGross: 3_000,
      executive: false,
      withholdingPct: 20,
      healthCoverEmployer: 50,
    });
    const csgNonDeductible = b.lines.find((l) => l.key === 'csgNonDeductible')!.amount;
    expect(b.netAfterTax).toBeCloseTo(
      b.netBeforeTax - (b.netBeforeTax + csgNonDeductible + 50) * 0.2,
      10,
    );
    expect(b.netBeforeTax * 0.8 - b.netAfterTax!).toBeCloseTo(27.39, 2);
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

  /** The lines the 2018 reform emptied stay present, at zero. */
  it('keeps the emptied lines in the breakdown at zero', () => {
    const b = payrollBreakdown({ monthlyGross: 3_000, executive: false });
    expect(b.lines.map((l) => l.key)).toContain('sickness');
    expect(b.lines.map((l) => l.key)).toContain('unemployment');
    expect(amount(b, 'sickness')).toBe(0);
    expect(amount(b, 'unemployment')).toBe(0);
  });

  /** Employer charges are listed apart, so the column still sums to the total. */
  it('lists what the employer pays into the CSG base without deducting it', () => {
    const b = payrollBreakdown({ monthlyGross: 5_000, executive: true, healthCoverEmployer: 20 });
    expect(b.employerCharges.map((c) => c.key)).toEqual(['executiveDeathCover', 'healthCover']);
    expect(b.employerCharges[0]!.amount).toBeCloseTo(60.075, 10);
    // 0.9825 x 5 000 + 60.075 + 20: both of them in the base.
    expect(b.csgBase).toBeCloseTo(4_992.575, 10);
    // Neither deducted: the 80.075 EUR costs the reader only the 9.7 % CSG-CRDS on it.
    const charged = b.employerCharges.reduce((sum, c) => sum + c.amount, 0);
    expect(net(5_000, false) - b.netBeforeTax).toBeCloseTo(charged * 0.097 + 5_000 * 0.00024, 10);
  });

  /** A non-cadre has neither of the two lines that tell the statuses apart. */
  it('gives a non-cadre no APEC and no death cover', () => {
    const b = payrollBreakdown({ monthlyGross: 5_000, executive: false });
    expect(amount(b, 'apec')).toBe(0);
    expect(b.employerCharges).toEqual([]);
    // At 5 000 EUR: 5.83 EUR of CSG-CRDS on the death cover, and 1.20 EUR of APEC.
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

/** The rates whose arithmetic is published, restated so a typo shows. */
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
