export interface AmortizationPoint {
  date: string; // YYYY-MM-DD
  balance: number; // outstanding balance at that date
  principalCum: number; // cumulative principal repaid
  interestCum: number; // cumulative interest paid
}

/**
 * The MODEL a loan's terms imply: what each payment is made of and when they end. Derived
 * from principal, rate, term and start day; what the loan OWES is
 * `LoanRow.remainingBalance`, kept in another type so the model never answers for it.
 */
export interface LoanSchedule {
  payoffDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  /**
   * Where the schedule says the balance stands today, which is NOT what the loan owes:
   * a reader who repaid early states less. Published so a screen can say "ahead of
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
 * `remainingBalance` is the stated balance and nothing else, the one `ValuationService`
 * subtracts, so the real-estate page and the wealth screen hold one debt.
 */
export interface LoanRow {
  accountId: string;
  name: string;
  /** Archiving is a shelf, not a settlement: listed and counted, marked. */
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
   * The day the reader typed. NOT a bound to count months with: the schedule starts on
   * the first of that month, so counting from here gives 239.5 months for a 240-month loan.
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
  // balance: an old valuation weighs like a fresh one, so the day travels with it.
  balanceAsOf: string | null;
  loan: LoanRow | null; // financing loan, if linked
  equity: number; // value - what that loan owes
  ltv: number | null; // loan-to-value: what that loan owes / value * 100
}

export interface RealEstateResponse {
  properties: PropertyRow[];
  loans: LoanRow[]; // every loan (including any not linked to a property)
  /**
   * The three figures that page shows, computed once here. The value covers the walls
   * this page lists; the debt covers every loan, whatever it funded.
   */
  totals: {
    propertyValue: number;
    debt: number; // total owed across every loan
    equity: number; // propertyValue - debt
  };
}
