/**
 * What a private-sector salary loses between gross and net, under the French régime
 * général, and the dated schedule of rates it is computed from.
 *
 * ## Why the schedule is data and not a comment
 *
 * `external-rules.ts` carries its effective dates in prose, which is right for figures a
 * regulator revises every few years. Payroll is not that: every line below moves on
 * 1 January, every year, without exception. A date nothing reads is the failure
 * `smic-freshness.test.ts` already caught once in this repository — the 1 November 2024
 * figure sitting under a comment that said 2026 — so `since` here is a value, read by
 * `payroll-freshness.test.ts` beside this file and printed on screen under the result.
 *
 * ## What it covers, and what it refuses
 *
 * One employee of the private sector, affiliated to the régime général, on a French
 * contract in metropolitan France, paid monthly, cadre or not, full time or part time.
 * Nothing else: the public sector and the self-employed are a second model rather than
 * three more rates, and nothing here computes them. This module has no scheme parameter
 * to refuse one with, and never had: the scope is the whole module, so the screen that
 * reads it states it in words beside the figure rather than offering a choice whose other
 * values only ever say no.
 *
 * ## `number` rather than `Decimal`
 *
 * For the reason `loan.ts` gives: nothing here is a stored amount. It is an estimate of a
 * payslip, drawn as a curve and rounded at display. The arithmetic is nonetheless exact
 * enough to land on the Urssaf's own model to the last binary digit on every case
 * `payroll.test.ts` pins.
 */

/**
 * The legal full-time working week, in hours: article L3121-27 of the code du travail.
 *
 * Deliberately outside `PAYROLL_RATES`. That object is a schedule dated by its own
 * `since`, rewritten whole every 1 January and guarded by a freshness test for exactly
 * that reason; the 35-hour week is not on that calendar — it has not moved since 2000 and
 * a reform of it would not be a rate change. Filing it under a `since: '2026-01-01'`
 * would date a figure that carries no date.
 */
export const LEGAL_WEEKLY_HOURS = 35;

/**
 * The same week as monthly hours: 35 × 52 / 12 = 151.666…, which every French payslip
 * prints rounded to 151,67 h.
 *
 * This is the basis a monthly gross is turned into an hourly rate against, and back. It
 * is a full time: a part time's own monthly hours are this figure times the contractual
 * share, and the screen applies that share once — an hourly rate does not change because
 * the contract is a half time, the monthly amount it makes does.
 */
export const LEGAL_MONTHLY_HOURS = (LEGAL_WEEKLY_HOURS * 52) / 12;

/**
 * The rates, ceilings and bases of a private-sector payslip, all at the same date.
 *
 * Percentages are the employee's share, in percent, except `executiveDeathCoverT1Pct`
 * which is the employer's and is here only because the CSG bites on it.
 */
export const PAYROLL_RATES = {
  /**
   * The day this whole schedule took effect, ISO. A value and not a comment: read by the
   * freshness test beside this file, and printed under the result on screen so a reader
   * knows which year's payslip they are being shown.
   */
  since: '2026-01-01',

  /**
   * Plafond annuel de la sécurité sociale, in euros: arrêté du 19 décembre 2025 fixing
   * the 2026 ceiling, +2.0 % on 2025's 47 100 EUR.
   */
  pass: 48_060,

  /**
   * Plafond mensuel, in euros — the PASS divided by twelve, as the arrêté states it. Every
   * tranche below is a multiple of this and not of the annual figure, because a payslip is
   * monthly: `48 060 / 12` happens to be exact here, and a year where it is not would make
   * the monthly ceiling the published one rather than a quotient.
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
   *
   * Everywhere else in France this line is zero, and has been since 1 January 2018, when
   * the loi de financement de la sécurité sociale pour 2018 removed the employee's health
   * and unemployment contributions and raised the CSG by 1.7 points in their place. The
   * zero is shown on screen rather than hidden: it left a reader's payslip within living
   * memory and its silent absence is a question they will ask.
   */
  sicknessLocalPct: 1.3,

  /**
   * Assurance chômage, employee's share: zero since 1 October 2018, same reform. Named
   * here so the screen can print the line at zero with the date that emptied it.
   */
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
   * 0.21 / 0.14. Same source.
   *
   * Owed only by an employee whose gross passes the monthly ceiling — that is the
   * contribution's own condition, not a simplification — so a salary at or under the PMSS
   * pays none of it however many months it lasts.
   */
  cetPct: 0.14,

  /**
   * APEC, the cadres' employment agency: convention of 18 November 1966 as amended,
   * 0.06 % split 0.036 employer / 0.024 employee. Cadres only.
   */
  apecPct: 0.024,

  /**
   * How many monthly ceilings the APEC's base stops at. Tranches A and B of the old
   * Agirc scheme, which is four ceilings and not the eight the Agirc-Arrco tranches run
   * to. Measured against the Urssaf's model rather than assumed: at 20 000 EUR a month the
   * two answers part company by 0.96 EUR, and this is the whole of it.
   */
  apecCeilings: 4,

  /**
   * Prévoyance cadre, tranche A, **paid by the employer**: article 1 of the convention
   * collective nationale du 14 mars 1947, carried over by the accord national
   * interprofessionnel of 17 November 2017. 1.50 % of tranche A, and at least 1.50 %.
   *
   * It is in this table although no employee pays it, because the CSG-CRDS base counts an
   * employer's welfare contributions with no abatement: 1.50 % × 4 005 = 60.075 EUR, and
   * 9.7 % of that is 5.83 EUR a month that a cadre loses and a non-cadre does not. It is
   * the entire difference between the two statuses on this product's own benchmark, and a
   * schedule that leaves it out is wrong by that amount for every cadre.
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
   * How many monthly ceilings the tranches of this schedule run to. Past eight, the
   * Agirc-Arrco tranches end and other rules take over, so the screen stops drawing its
   * curve there rather than extending a line it cannot defend. The figures themselves stay
   * computable: a reader over the ceiling still gets an amount, it is only the curve that
   * stops.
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
   * Contractual hours as a share of a full time, in percent. Prorates the monthly ceiling,
   * and nothing else: a part-time employee's tranche 1 ends earlier, which is article
   * R243-10 of the code de la sécurité sociale. Defaults to a full time.
   */
  workingTimePct?: number;
  /**
   * The employee's share of the company health cover, in euros a month, or `null` when
   * the reader has not said. It is never zero by default: cover has been compulsory since
   * 1 January 2016 and every private-sector payslip carries a line for it, so assuming
   * zero would be stating a figure rather than admitting one is missing.
   */
  healthCoverEmployee?: number | null;
  /**
   * The employer's share of the same cover, same convention. It costs the employee
   * nothing directly and still lowers their net, because it enters the CSG-CRDS base
   * without abatement.
   */
  healthCoverEmployer?: number | null;
  /**
   * The reader's own withholding rate (prélèvement à la source), in percent, or `null`.
   * Never guessed: the default rate is a scale voted every year and applying it would
   * produce a figure the reader would believe. It is printed on their payslip.
   */
  withholdingPct?: number | null;
}

/**
 * The lines of the breakdown, in the order of the bulletin de paie clarifié set by the
 * arrêté of 25 February 2016, so a reader can follow their own payslip down the list.
 *
 * `csgNonDeductible` is the CSG and the CRDS together at 2.90 %, as that payslip prints
 * them. The two rates stay apart in `PAYROLL_RATES`, where they have two different texts
 * behind them.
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
 * Something the employer pays that the employee never sees leave their salary, and that
 * still lowers their net because the CSG counts it. Shown apart from the lines above,
 * because adding it to them would make the column stop summing to the total.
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
 * Deliberately not rounded anywhere: every intermediate stays a full double and the
 * rounding happens once, at display. That is not a refinement, it is what makes the four
 * benchmark cases land on the Urssaf's published model digit for digit rather than within
 * a cent of it — rounding each line first moves the 5 000 EUR cadre case by one cent and
 * the 10 000 EUR one by two.
 *
 * A gross of zero or less gives a breakdown of zeros rather than a thrown error: the
 * screen is recomputed on every keystroke and an emptied field is an ordinary state.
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
  // The proration is of the ceiling and never of the salary: a half-time employee paid
  // 5 000 EUR crosses their tranche 1 at 2 002.50, which is the point of the rule.
  const monthlyCeiling = R.pmss * (Math.max(0, workingTimePct) / 100);
  const tranche2Top = monthlyCeiling * R.tranche2Ceilings;
  const tranche1 = Math.min(gross, monthlyCeiling);
  const tranche2 = Math.max(0, Math.min(gross, tranche2Top) - monthlyCeiling);
  const trancheTotal = tranche1 + tranche2;

  // Paid by the employer, and in the employee's CSG base all the same. The death cover is
  // a share of tranche A, which is the same prorated ceiling as tranche 1.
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

  // The abatement runs out at four annual ceilings, so the monthly salary above
  // 4 PASS / 12 enters the base whole. The employer's contributions never get it at all.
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
    netAfterTax: withholdingPct === null ? null : netBeforeTax * (1 - withholdingPct / 100),
    contributionRatePct: gross > 0 ? (employeeContributions / gross) * 100 : 0,
    overTrancheCeiling: gross > tranche2Top,
  };
}
