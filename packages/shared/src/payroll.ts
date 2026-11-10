/**
 * What a private-sector salary loses between gross and net, under the French régime
 * général, and the dated schedule of rates it is computed from.
 *
 * Every line moves on 1 January, so the schedule's date is a value (`since`), read by
 * `payroll-freshness.test.ts` and printed under the result, rather than prose.
 *
 * Scope: one private-sector employee of the régime général, metropolitan France, paid
 * monthly, cadre or not, full or part time. The public sector and the self-employed are a
 * second model; the screen states the scope beside the figure.
 *
 * `number` rather than `Decimal`, as in `loan.ts`: an estimate of a payslip, not a stored
 * amount, which still matches the Urssaf's model exactly on every case `payroll.test.ts`
 * pins.
 */

/**
 * The legal full-time working week, in hours: article L3121-27 of the code du travail.
 * Outside `PAYROLL_RATES`, whose `since` is rewritten every January: this has not moved
 * since 2000.
 */
export const LEGAL_WEEKLY_HOURS = 35;

/**
 * The same week as monthly hours: 35 × 52 / 12 = 151.666…, printed 151,67 h on every
 * payslip. A full time; a part time scales the monthly amount, not the hourly rate.
 */
export const LEGAL_MONTHLY_HOURS = (LEGAL_WEEKLY_HOURS * 52) / 12;

/**
 * The rates, ceilings and bases of a private-sector payslip, all at the same date.
 *
 * Percentages are the employee's share, in percent, except `executiveDeathCoverT1Pct`
 * which is the employer's and is here only because the CSG bites on it.
 */
export const PAYROLL_RATES = {
  /** The day this whole schedule took effect, ISO, read by the freshness test and shown. */
  since: '2026-01-01',

  /**
   * Plafond annuel de la sécurité sociale, in euros: arrêté du 19 décembre 2025 fixing
   * the 2026 ceiling, +2.0 % on 2025's 47 100 EUR.
   */
  pass: 48_060,

  /**
   * Plafond mensuel, in euros: the PASS divided by twelve, as the arrêté states it. The
   * tranches are multiples of this published figure, not of a quotient.
   */
  pmss: 4_005,

  /**
   * Vieillesse plafonnée, on tranche 1: article D242-4 of the code de la sécurité sociale,
   * employee's share.
   */
  oldAgeCappedPct: 6.9,

  /** Vieillesse déplafonnée, on the whole gross: same article, employee's share. */
  oldAgeUncappedPct: 0.4,

  /**
   * Maladie, employee's share, under the régime local d'Alsace-Moselle: articles D242-10
   * and D325-8, at the rate the conseil d'administration of the régime local set.
   * Elsewhere zero since 1 January 2018 (LFSS 2018 moved it onto the CSG); the zero is
   * shown on screen.
   */
  sicknessLocalPct: 1.3,

  /** Assurance chômage, employee's share: zero since 1 October 2018, same reform; shown. */
  unemploymentPct: 0,

  /**
   * Retraite complémentaire Agirc-Arrco, tranche 1, employee's share.
   *
   * From *Chiffr'Agirc-Arrco 2026*: contractual rate 6.20 % on tranche 1, split 3.72
   * employer / 2.48 employee, times the 127 % taux d'appel. 2.48 × 1.27 = 3.1496, which
   * the federation itself publishes rounded to 3.15.
   */
  supplementaryT1Pct: 3.15,

  /**
   * Same, tranche 2: contractual 17.00 %, split 10.20 / 6.80, times 127 %.
   * 6.80 × 1.27 = 8.636, published as 8.64.
   */
  supplementaryT2Pct: 8.64,

  /** Contribution d'équilibre général, tranche 1: 2.15 % split 1.29 / 0.86. Same source. */
  cegT1Pct: 0.86,

  /** CEG, tranche 2: 2.70 % split 1.62 / 1.08. Same source. */
  cegT2Pct: 1.08,

  /**
   * Contribution d'équilibre technique, on tranches 1 and 2 together: 0.35 % split
   * 0.21 / 0.14. Same source. Owed only when the gross passes the PMSS, the
   * contribution's own condition.
   */
  cetPct: 0.14,

  /**
   * APEC, the cadres' employment agency: convention of 18 November 1966 as amended,
   * 0.06 % split 0.036 employer / 0.024 employee. Cadres only.
   */
  apecPct: 0.024,

  /**
   * How many monthly ceilings the APEC's base stops at: tranches A and B of the old Agirc
   * scheme, four, not eight. Measured against the Urssaf's model (0.96 EUR apart at
   * 20 000 EUR a month otherwise).
   */
  apecCeilings: 4,

  /**
   * Prévoyance cadre, tranche A, **paid by the employer**: article 1 of the convention
   * collective nationale du 14 mars 1947, carried over by the accord national
   * interprofessionnel of 17 November 2017. 1.50 % of tranche A, and at least 1.50 %.
   *
   * Here because the CSG-CRDS base counts it with no abatement: 9.7 % of 60.075 EUR is the
   * 5.83 EUR a month a cadre loses and a non-cadre does not.
   */
  executiveDeathCoverT1Pct: 1.5,

  /**
   * The abatement for professional expenses on the CSG-CRDS base, in percent: article
   * L136-1-1 of the code de la sécurité sociale. The base is 98.25 % of the salary.
   */
  csgAbatementPct: 1.75,

  /**
   * How many annual ceilings the abatement above stops at: four. Past 4 PASS the base is
   * the whole salary. Article L136-2, II.
   */
  csgAbatementCeilings: 4,

  /** CSG deductible from income tax: article L136-8, I, 1°. */
  csgDeductiblePct: 6.8,

  /** CSG not deductible from income tax: same article. */
  csgNonDeductiblePct: 2.4,

  /**
   * CRDS: article 14 of ordonnance n° 96-50 of 24 January 1996, unchanged since. Shares
   * the CSG's base, which is why a payslip prints the two together as one
   * "CSG/CRDS non déductible" line at 2.90 %.
   */
  crdsPct: 0.5,

  /**
   * How many monthly ceilings the tranches run to. Past eight other rules take over, so
   * the screen stops its curve there; the figures stay computable.
   */
  tranche2Ceilings: 8,
} as const;

/** What a reader tells the calculator. Amounts are monthly and in euros. */
export interface PayrollInput {
  /** Monthly gross salary, in euros. */
  monthlyGross: number;
  /** Cadre, in the sense of the 1947 convention. Changes the APEC and the death cover. */
  executive: boolean;
  /** Employed under the régime local d'Alsace-Moselle. */
  alsaceMoselle?: boolean;
  /**
   * Contractual hours as a share of a full time, in percent. Prorates the monthly ceiling
   * only (article R243-10 of the code de la sécurité sociale). Defaults to a full time.
   */
  workingTimePct?: number;
  /**
   * The employee's share of the company health cover, euros a month, or `null` when not
   * said: never zero by default, since cover has been compulsory since 1 January 2016.
   */
  healthCoverEmployee?: number | null;
  /** The employer's share of the same cover: it enters the CSG-CRDS base without abatement. */
  healthCoverEmployer?: number | null;
  /**
   * The reader's own withholding rate (prélèvement à la source), in percent, or `null`.
   * Never guessed: it is printed on their payslip.
   */
  withholdingPct?: number | null;
}

/**
 * The lines of the breakdown, in the order of the bulletin de paie clarifié set by the
 * arrêté of 25 February 2016. `csgNonDeductible` is the CSG and the CRDS together at
 * 2.90 %, as that payslip prints them.
 */
export type PayrollLineKey =
  | 'sickness'
  | 'healthCover'
  | 'oldAgeCapped'
  | 'oldAgeUncapped'
  | 'supplementaryT1'
  | 'cegT1'
  | 'supplementaryT2'
  | 'cegT2'
  | 'cet'
  | 'unemployment'
  | 'apec'
  | 'csgDeductible'
  | 'csgNonDeductible';

/** One line of the payslip: what it is charged on, at what rate, for how much. */
export interface PayrollLine {
  key: PayrollLineKey;
  /** The rate in percent, or `null` for a line stated as an amount (the health cover). */
  ratePct: number | null;
  /** What the rate applied to, in euros. Zero where the rate is null. */
  base: number;
  /** What it takes from the salary, in euros. */
  amount: number;
}

/**
 * Something the employer pays that still lowers the employee's net through the CSG base.
 * Apart from the lines, which must sum to the total.
 */
export interface EmployerCharge {
  key: 'executiveDeathCover' | 'healthCover';
  amount: number;
}

/** A private-sector payslip, from gross to net. */
export interface PayrollBreakdown {
  monthlyGross: number;
  /** Tranche 1: the gross up to the monthly ceiling, prorated for a part time. */
  tranche1: number;
  /** Tranche 2: from one ceiling to eight. */
  tranche2: number;
  /** The monthly ceiling actually used, after the part-time proration. */
  monthlyCeiling: number;
  /** Every line of the payslip, including those at zero. */
  lines: PayrollLine[];
  /** What the employer pays into the employee's CSG base without paying them. */
  employerCharges: EmployerCharge[];
  /** What the CSG and the CRDS were charged on. */
  csgBase: number;
  /** The sum of `lines`. */
  employeeContributions: number;
  /** Gross less the contributions: the "net à payer avant impôt" of a payslip. */
  netBeforeTax: number;
  /**
   * `netBeforeTax` less the withholding, or `null` when the reader gave no rate. Null and
   * not the gross: an unknown tax is shown unknown.
   */
  netAfterTax: number | null;
  /** The contributions as a share of the gross, in percent. */
  contributionRatePct: number;
  /** True when the gross passes the eighth ceiling this schedule's tranches stop at. */
  overTrancheCeiling: boolean;
}

const pct = (rate: number, base: number) => (rate / 100) * base;

/**
 * The gross-to-net of one month of a private-sector salary.
 *
 * Never rounded inside: rounding each line moves the Urssaf's 5 000 EUR cadre case by a
 * cent and the 10 000 EUR one by two. A gross of zero or less gives zeros, not an error:
 * an emptied field is ordinary.
 */
export function payrollBreakdown(input: PayrollInput): PayrollBreakdown {
  const {
    monthlyGross,
    executive,
    alsaceMoselle = false,
    workingTimePct = 100,
    healthCoverEmployee = null,
    healthCoverEmployer = null,
    withholdingPct = null,
  } = input;
  const R = PAYROLL_RATES;

  const gross = Math.max(0, monthlyGross);
  // The ceiling is prorated, never the salary: a half time at 5 000 EUR crosses tranche 1
  // at 2 002.50.
  const monthlyCeiling = R.pmss * (Math.max(0, workingTimePct) / 100);
  const tranche2Top = monthlyCeiling * R.tranche2Ceilings;
  const tranche1 = Math.min(gross, monthlyCeiling);
  const tranche2 = Math.max(0, Math.min(gross, tranche2Top) - monthlyCeiling);
  const trancheTotal = tranche1 + tranche2;

  // In the employee's CSG base all the same; the death cover is on tranche A, the same
  // prorated ceiling as tranche 1.
  const employerCharges: EmployerCharge[] = [];
  if (executive) {
    employerCharges.push({
      key: 'executiveDeathCover',
      amount: pct(R.executiveDeathCoverT1Pct, tranche1),
    });
  }
  if (healthCoverEmployer !== null) {
    employerCharges.push({ key: 'healthCover', amount: Math.max(0, healthCoverEmployer) });
  }
  const employerInCsgBase = employerCharges.reduce((sum, c) => sum + c.amount, 0);

  // Past 4 PASS / 12 the salary enters the base whole; employer contributions get no
  // abatement at all.
  const abatementTop = (R.pass * R.csgAbatementCeilings) / 12;
  const abated = Math.min(gross, abatementTop);
  const csgBase =
    abated * (1 - R.csgAbatementPct / 100) + Math.max(0, gross - abatementTop) + employerInCsgBase;

  const apecBase = Math.min(gross, R.pmss * R.apecCeilings);

  const line = (key: PayrollLineKey, ratePct: number, base: number): PayrollLine => ({
    key,
    ratePct,
    base,
    amount: pct(ratePct, base),
  });

  const lines: PayrollLine[] = [
    // Santé. Zero outside Alsace-Moselle, and printed anyway: see `sicknessLocalPct`.
    line('sickness', alsaceMoselle ? R.sicknessLocalPct : 0, gross),
    {
      key: 'healthCover',
      ratePct: null,
      base: 0,
      amount: healthCoverEmployee === null ? 0 : Math.max(0, healthCoverEmployee),
    },
    // Retraite.
    line('oldAgeCapped', R.oldAgeCappedPct, tranche1),
    line('oldAgeUncapped', R.oldAgeUncappedPct, gross),
    line('supplementaryT1', R.supplementaryT1Pct, tranche1),
    line('cegT1', R.cegT1Pct, tranche1),
    line('supplementaryT2', R.supplementaryT2Pct, tranche2),
    line('cegT2', R.cegT2Pct, tranche2),
    line('cet', gross > monthlyCeiling ? R.cetPct : 0, trancheTotal),
    // Chômage, at zero since 2018.
    line('unemployment', R.unemploymentPct, gross),
    // Autres.
    line('apec', executive ? R.apecPct : 0, apecBase),
    // CSG et CRDS.
    line('csgDeductible', R.csgDeductiblePct, csgBase),
    line('csgNonDeductible', R.csgNonDeductiblePct + R.crdsPct, csgBase),
  ];

  const employeeContributions = lines.reduce((sum, l) => sum + l.amount, 0);
  const netBeforeTax = gross - employeeContributions;
  const netTaxable =
    netBeforeTax +
    lines.find((l) => l.key === 'csgNonDeductible')!.amount +
    (employerCharges.find((c) => c.key === 'healthCover')?.amount ?? 0);

  return {
    monthlyGross: gross,
    tranche1,
    tranche2,
    monthlyCeiling,
    lines,
    employerCharges,
    csgBase,
    employeeContributions,
    netBeforeTax,
    netAfterTax:
      withholdingPct === null ? null : netBeforeTax - netTaxable * (withholdingPct / 100),
    contributionRatePct: gross > 0 ? (employeeContributions / gross) * 100 : 0,
    overTrancheCeiling: gross > tranche2Top,
  };
}
