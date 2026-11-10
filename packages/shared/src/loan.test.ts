import { describe, expect, it } from 'vitest';
import { loanFromInstalment, loanInstalment } from './loan.js';

/**
 * One loan, quoted by every screen that quotes one.
 *
 * The constant-annuity formula was written four times, twice character for character.
 * The copies had already parted company on a fifth term: the mortgage simulator counted
 * the borrower's insurance, the service that amortizes the reader's real loan did not,
 * so the same loan carried two monthly payments, and the API's was the one that fed
 * `loanMonthly`, the debt ratio, and the verdict on the insights grid.
 */

// The demonstration account's own mortgage: 195 000 EUR at 2.4 % over 300 months.
const HOUSE = { principal: 195_000, ratePct: 2.4, termMonths: 300 };

describe('loanInstalment', () => {
  it('splits a constant annuity into capital-and-interest and insurance', () => {
    const bare = loanInstalment(HOUSE);
    // r = 0.002, n = 300: principal * r / (1 - (1+r)^-n).
    expect(bare.payment).toBeCloseTo(865.01, 2);
    expect(bare.insurance).toBe(0);
    expect(bare.monthly).toBe(bare.payment);
  });

  /**
   * The gap the API could not see. The premium is a share of the original principal, so
   * it is the same every month and never enters the amortization; it simply rides on top.
   */
  it('adds the insurance without disturbing the amortized part', () => {
    const insured = loanInstalment({ ...HOUSE, insurancePct: 0.15 });
    expect(insured.payment).toBeCloseTo(loanInstalment(HOUSE).payment, 10);
    expect(insured.insurance).toBeCloseTo(24.375, 3);
    expect(insured.monthly - insured.payment).toBeCloseTo(insured.insurance, 10);
  });

  /** At a zero rate the annuity is 0/0, so the capital is simply spread. */
  it('spreads the capital evenly at a zero rate', () => {
    expect(loanInstalment({ principal: 12_000, ratePct: 0, termMonths: 24 }).payment).toBe(500);
  });

  it('answers nothing rather than dividing by a term of zero', () => {
    expect(loanInstalment({ principal: 1_000, ratePct: 3, termMonths: 0 })).toEqual({
      payment: 0,
      insurance: 0,
      monthly: 0,
    });
  });
});

describe('loanFromInstalment', () => {
  /**
   * The borrowing-capacity simulator writes the formula the other way round. Written out
   * a second time it would drift the moment either gained a term, so the assertion is
   * that the two really are one function read in two directions.
   */
  it('is the inverse of the instalment, at every rate and term offered', () => {
    for (const ratePct of [0, 1.5, 3.5, 7, 25]) {
      for (const years of [10, 15, 20, 25, 30]) {
        const months = years * 12;
        const { payment } = loanInstalment({ principal: 195_000, ratePct, termMonths: months });
        expect(loanFromInstalment(payment, ratePct, months), `${ratePct}% / ${years}y`).toBeCloseTo(
          195_000,
          6,
        );
      }
    }
  });

  it('is the inverse of the instalment with its insurance, which counts inside the capacity', () => {
    const { monthly } = loanInstalment({
      principal: 195_000,
      ratePct: 3.5,
      termMonths: 240,
      insurancePct: 0.15,
    });
    expect(loanFromInstalment(monthly, 3.5, 240, 0.15)).toBeCloseTo(195_000, 6);
  });

  it('borrows nothing on no capacity and on no term', () => {
    expect(loanFromInstalment(0, 3, 240)).toBe(0);
    expect(loanFromInstalment(-100, 3, 240)).toBe(0);
    expect(loanFromInstalment(900, 3, 0)).toBe(0);
  });
});
