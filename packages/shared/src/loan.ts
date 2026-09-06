/**
 * What a fixed-rate loan costs per month, in one place.
 *
 * The constant-annuity formula was written four times: twice character for character in
 * `RealEstateService.amortize` and `demo-model.ts`, once again in the mortgage simulator,
 * and once more as its own inverse in the borrowing-capacity simulator. Four copies of
 * one formula is a cost waiting to be paid; what made it a defect already is the fifth
 * term, below.
 *
 * ## The borrower's insurance
 *
 * The simulator counts it. The API that amortizes the reader's real loan does not, so the
 * same loan is quoted two different monthly payments -- and the API's figure is the one
 * that feeds `loanMonthly`, therefore the debt ratio, therefore the "below / above the
 * HCSF ceiling" verdict on the insights grid. On a 200 000 EUR loan at 0.15 % a year the
 * gap is 25 EUR a month, which is small until it is the wrong side of a threshold.
 *
 * The gap is not closed here, because it cannot be: no column carries the insurance on a
 * loan account (`Account` has `loanOriginalPrincipal`, `loanRatePct` and
 * `loanTermMonths`, and nothing else about the terms). What this function does is make
 * the omission a named, missing *input* rather than a missing branch in one of four
 * copies of a formula. `insurancePct` is optional and the API passes nothing; the day the
 * column exists, one call site gains one argument and every screen agrees.
 *
 * ## Numbers, not Decimal
 *
 * Deliberate and stated, because `the project notes` says money never floats. Nothing here is an
 * amount that gets stored: it is a schedule projected over hundreds of months, read off a
 * chart and rounded before it is shown, and all four call sites were already computing it
 * in `number`. Making the schedule exact means making the whole of `real-estate.service`
 * exact -- it reads its balances through `Number(b.balance.toString())` -- which is a
 * separate piece of work on a separate file. Moving the formula here does not make that
 * work harder; it puts it behind one signature instead of four.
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
   * Annual borrower's insurance premium, in percent of the original principal -- the way
   * a French offer states it. Absent where nothing carries the figure, which is every
   * caller on the API side today. See above.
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
   * `payment + insurance`, which is what the borrower actually pays.
   *
   * Stated here and nowhere else. The one screen that shows this sum was adding the two
   * halves back together itself, which is a second definition of a figure this function
   * already holds both parts of -- and a second definition is what the whole of this
   * change exists to remove. Callers with no insurance to add read `payment`.
   */
  monthly: number;
}

/**
 * The constant monthly instalment of a fixed-rate loan.
 *
 * `principal * r / (1 - (1 + r)^-n)` with `r` the monthly rate, falling back to a
 * straight-line split at a zero rate, where that quotient is 0/0.
 *
 * The premium is a share of the *original* principal and not of the outstanding balance,
 * which is the common French contract and the one the simulator's field is labelled for:
 * it stays the same every month, so it never enters the amortization and simply rides on
 * top of the annuity.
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
 * The other direction: how much a given monthly capacity borrows.
 *
 * The present value of the same annuity, `monthly * (1 - (1 + r)^-n) / r`. It is the
 * inverse of `loanInstalment` and is asserted to be so, because a fourth copy of the
 * formula written the other way round is still a fourth copy: the two drifted apart the
 * moment one of them gained a term.
 *
 * No insurance here. What a lender caps is the whole instalment, insurance included, so
 * the capacity a monthly figure buys is the capacity of the *capital* half of it, and
 * subtracting the premium is the caller's business -- it depends on a rate applied to the
 * principal this function has not computed yet.
 */
export function loanFromInstalment(monthly: number, ratePct: number, termMonths: number): number {
  if (monthly <= 0 || termMonths <= 0) return 0;
  const r = ratePct / 100 / 12;
  return r > 0 ? (monthly * (1 - Math.pow(1 + r, -termMonths))) / r : monthly * termMonths;
}
