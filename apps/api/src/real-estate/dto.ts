export interface AmortizationPoint {
  date: string; // YYYY-MM-DD
  balance: number; // outstanding balance at that date
  principalCum: number; // cumulative principal repaid
  interestCum: number; // cumulative interest paid
}

/**
 * The MODEL a loan's terms imply: what each payment is made of and when they end.
 *
 * Everything here is derived from a principal, a rate, a term and a start day -- nothing
 * here is a figure the reader stated. That is the whole reason it sits in a type of its
 * own, `null` on a loan whose terms cannot build one: what a loan OWES is
 * `LoanRow.remainingBalance` beside it, and the day this shape and that figure were one
 * type, the model quietly answered for the datum on every screen. See `LoanRow`.
 */
export interface LoanSchedule {
  payoffDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  /**
   * Where the schedule says the balance stands today, which is NOT what the loan owes.
   *
   * Named apart from `LoanRow.remainingBalance` and never mixed with it: a reader who
   * repaid 30 000 early states 180 000 while this figure still reads 200 168,57. It is
   * published because the two apart is the only way a screen can ever say "ahead of
   * schedule"; it answers no total.
   */
  modelledBalance: number;
  paidPrincipal: number; // principal the schedule has repaid to date
  paidInterest: number; // interest the schedule has paid to date
  totalInterest: number; // interest over the whole term
  progressPct: number; // principal repaid / original principal * 100
  currentPrincipal: number; // next payment: principal part (builds equity)
  currentInterest: number; // next payment: interest part (cost)
  points: AmortizationPoint[]; // yearly points for the chart
}

/**
 * A loan account: what it owes, the terms it was typed with, and the model they imply.
 *
 * THE RULE THIS SHAPE HOLDS: the balance the reader stated is a DATUM, the schedule is a
 * MODEL, and a model never replaces a datum. `remainingBalance` is therefore the stated
 * balance and nothing else -- the very figure `ValuationService` subtracts from net worth
 * -- so the real-estate page and /patrimoine cannot come to hold two different debts. The schedule
 * answers the split, the payoff day and the chart, and answers no total.
 *
 * Measured, on the day this was one type: a reader with a mortgage partly repaid early, a
 * SCPI bought on credit, a car loan and a loan with no term stated 246 000 of debt;
 * /patrimoine said 246 000, this response said 244 516,40 and the real-estate tile said
 * 200 168,57 -- the model on one side, and two different perimeters on the other.
 */
export interface LoanRow {
  accountId: string;
  name: string;
  /**
   * Archiving is a shelf and not a settlement, so an archived loan is listed and counted
   * like any other -- marked, so the reader can see which. The reason lives in
   * `RealEstateService.computeForUser`.
   */
  archived: boolean;
  /** What this loan owes: the latest balance the reader stated, absent one zero. */
  remainingBalance: number;
  /** Day that balance was stated (YYYY-MM-DD), null when none ever was. */
  balanceAsOf: string | null;
  originalPrincipal: number;
  ratePct: number;
  /** Null when the reader never filled one in, which is a loan without a schedule. */
  termMonths: number | null;
  /**
   * The day the reader typed, which is the datum and what the forms hand back.
   *
   * NOT a bound to count months with: the schedule is walked from the first of that
   * month, so `points[0].date` and `payoffDate` sit on the first while this one may
   * not. Counting from here to `payoffDate` gives 239.5 months for a 240-month loan.
   */
  startDate: string | null;
  /** The model, or null: a principal, a term and a start day are what one needs. */
  schedule: LoanSchedule | null;
}

export interface PropertyRow {
  accountId: string;
  name: string;
  institution: string | null;
  openedAt: string | null; // acquisition date (YYYY-MM-DD)
  kind: string | null; // residence_principale|residence_secondaire|locatif|lmnp|scpi|autre
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  details: Record<string, unknown> | null; // rich real-estate sheet
  /** See `LoanRow.archived`: listed and counted, marked so the reader can see which. */
  archived: boolean;
  value: number;
  // Day the value above was stated (YYYY-MM-DD), null when the property carries no
  // balance at all. A property is worth what it was last valued at, and a valuation
  // written three years ago weighs in the net worth exactly like a quote taken this
  // morning: the day travels with the figure so the reader can see which they have.
  balanceAsOf: string | null;
  loan: LoanRow | null; // financing loan, if linked
  equity: number; // value - what that loan owes
  ltv: number | null; // loan-to-value: what that loan owes / value * 100
}

export interface RealEstateResponse {
  properties: PropertyRow[];
  loans: LoanRow[]; // every loan (including any not linked to a property)
  /**
   * The three figures that page shows, computed once here so the page adds nothing up.
   *
   * The two sides have two perimeters, on purpose, and the docblock on
   * `RealEstateService.computeForUser` holds the reason: the value is the WALLS this
   * page lists, paper real estate being a category of its own now, while the debt is
   * EVERY loan, because what a reader owes does not depend on the nature of what it
   * funded. A third answer recomputed in the browser is what put 45 831,43 of a
   * reader's debt on no screen at all.
   */
  totals: {
    propertyValue: number;
    debt: number; // total owed across every loan
    equity: number; // propertyValue - debt
  };
}
