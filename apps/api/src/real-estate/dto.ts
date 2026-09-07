export interface AmortizationPoint {
  date: string; // YYYY-MM-DD
  balance: number; // outstanding balance at that date
  principalCum: number; // cumulative principal repaid
  interestCum: number; // cumulative interest paid
}

export interface LoanAmortization {
  accountId: string;
  name: string;
  originalPrincipal: number;
  ratePct: number;
  termMonths: number;
  /**
   * The day the reader typed, which is the datum and what the forms hand back.
   *
   * NOT a bound to count months with: the schedule is walked from the first of that
   * month, so `schedule[0].date` and `payoffDate` sit on the first while this one may
   * not. Counting from here to `payoffDate` gives 239.5 months for a 240-month loan.
   */
  startDate: string;
  payoffDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  remainingBalance: number;
  paidPrincipal: number; // principal repaid to date (equity built)
  paidInterest: number; // interest paid to date (cost)
  totalInterest: number; // interest over the whole loan
  progressPct: number; // principal repaid / original principal * 100
  currentPrincipal: number; // next payment: principal part (builds equity)
  currentInterest: number; // next payment: interest part (cost)
  schedule: AmortizationPoint[]; // yearly points for the chart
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
  value: number;
  // Day the value above was stated (YYYY-MM-DD), null when the property carries no
  // balance at all. A property is worth what it was last valued at, and a valuation
  // written three years ago weighs in the net worth exactly like a quote taken this
  // morning: the day travels with the figure so the reader can see which they have.
  balanceAsOf: string | null;
  loan: LoanAmortization | null; // financing loan, if linked
  equity: number; // value - outstanding loan balance
  ltv: number | null; // loan-to-value: remaining balance / value * 100
}

export interface RealEstateResponse {
  properties: PropertyRow[];
  loans: LoanAmortization[]; // every loan (including any not linked to a property)
  totals: {
    propertyValue: number;
    debt: number; // total outstanding across loans
    equity: number; // propertyValue - debt (real-estate equity)
  };
}
