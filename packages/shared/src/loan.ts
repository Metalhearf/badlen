/**
 * What a fixed-rate loan costs per month, in one place, so the amortization, the demo
 * model and the two simulators cannot quote one loan two different payments.
 *
 * The borrower's insurance is a named but unsupplied input: no column carries it on a
 * loan account, so the API passes nothing and the simulators pass a rate. The day the
 * column exists, one call site gains one argument and every screen agrees.
 *
 * `number` rather than `Decimal`, against the house rule, because nothing here is a
 * stored amount: it is a schedule projected over hundreds of months, read off a chart and
 * rounded before it is shown. Making it exact means making `real-estate.service` exact,
 * which reads its balances through `Number(b.balance.toString())`.
 */

/** The terms of a fixed-rate amortizing loan. */
export interface LoanTerms {
  /** Amount borrowed, in euros. */
  principal: number;
  /** Annual nominal rate, in percent. Zero gives a straight-line repayment. */
  ratePct: number;
  /** Number of monthly instalments. */
  termMonths: number;
  /**
   * Annual borrower's insurance premium, in percent of the original principal, the way a
   * French offer states it. Absent where nothing carries the figure.
   */
  insurancePct?: number;
}

/** What leaves the account each month, split the way an offer states it. */
export interface LoanInstalment {
  /** Capital and interest: the constant annuity. */
  payment: number;
  /** The insurance premium per month. Zero when no rate was stated. */
  insurance: number;
  /**
   * `payment + insurance`, which is what the borrower actually pays. Stated here so no
   * screen adds the two halves back together itself. Callers with no insurance read
   * `payment`.
   */
  monthly: number;
}

/**
 * The constant monthly instalment of a fixed-rate loan, falling back to a straight-line
 * split at a zero rate, where the quotient is 0/0.
 *
 * The premium is a share of the original principal and not of the outstanding balance,
 * which is the common French contract: it never enters the amortization and rides on top
 * of the annuity.
 */
export function loanInstalment(terms: LoanTerms): LoanInstalment {
  const { principal, ratePct, termMonths, insurancePct = 0 } = terms;
  if (termMonths <= 0) return { payment: 0, insurance: 0, monthly: 0 };
  const r = ratePct / 100 / 12;
  const payment =
    r > 0 ? (principal * r) / (1 - Math.pow(1 + r, -termMonths)) : principal / termMonths;
  const insurance = (principal * (insurancePct / 100)) / 12;
  return { payment, insurance, monthly: payment + insurance };
}

/**
 * The other direction: how much a given monthly capacity borrows. The present value of
 * the same annuity, asserted to be the inverse of `loanInstalment`.
 *
 * No insurance here: a lender caps the whole instalment, so the capacity a monthly figure
 * buys is the capacity of its capital half, and subtracting the premium is the caller's
 * business since it depends on a principal this function has not computed yet.
 */
export function loanFromInstalment(monthly: number, ratePct: number, termMonths: number): number {
  if (monthly <= 0 || termMonths <= 0) return 0;
  const r = ratePct / 100 / 12;
  return r > 0 ? (monthly * (1 - Math.pow(1 + r, -termMonths))) / r : monthly * termMonths;
}
