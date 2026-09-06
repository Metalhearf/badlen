import { Injectable } from '@nestjs/common';
import { loanInstalment } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ymd } from '../common/date-utc';
import { round2 } from '../common/num';
import type { AmortizationPoint, LoanAmortization, PropertyRow, RealEstateResponse } from './dto';

// A loan account joined with the fields the amortization needs.
interface LoanAccount {
  id: string;
  name: string;
  openedAt: Date | null;
  loanOriginalPrincipal: { toString(): string } | null;
  loanRatePct: { toString(): string } | null;
  loanTermMonths: number | null;
  linkedAccountId: string | null;
}

/**
 * Real-estate and mortgage view. Turns a loan account's terms (principal, rate,
 * term, start date) into a full amortization: monthly payment, the principal vs
 * interest split (equity built vs money spent on interest), how much is repaid,
 * the payoff date and a yearly schedule for charting. Properties are valued from
 * their latest manual balance and paired with their financing loan for equity.
 */
@Injectable()
export class RealEstateService {
  constructor(private readonly prisma: PrismaService) {}

  async computeForUser(userId: string): Promise<RealEstateResponse> {
    const accounts = await this.prisma.account.findMany({
      where: { userId, type: { in: ['real_estate', 'loan'] }, archivedAt: null },
      include: { manualBalances: { orderBy: { date: 'desc' }, take: 1 } },
    });

    const latestBalance = (id: string): number => {
      const acc = accounts.find((a) => a.id === id);
      const b = acc?.manualBalances[0];
      return b ? Number(b.balance.toString()) : 0;
    };
    /** The day that balance was stated, which is how old the value below is. */
    const latestBalanceDay = (id: string): string | null => {
      const b = accounts.find((a) => a.id === id)?.manualBalances[0];
      return b ? ymd(b.date) : null;
    };

    const now = new Date();
    const loanAccounts = accounts.filter((a) => a.type === 'loan');
    const loans: LoanAmortization[] = [];
    for (const l of loanAccounts) {
      const amort = this.amortize(l as LoanAccount, latestBalance(l.id), now);
      if (amort) loans.push(amort);
    }

    const properties: PropertyRow[] = accounts
      .filter((a) => a.type === 'real_estate')
      .map((p) => {
        const value = latestBalance(p.id);
        // A loan links to the property it funds via linkedAccountId.
        const loan = loans.find((ln) => {
          const src = loanAccounts.find((la) => la.id === ln.accountId);
          return src?.linkedAccountId === p.id;
        });
        const outstanding = loan?.remainingBalance ?? 0;
        return {
          accountId: p.id,
          name: p.name,
          institution: p.institution,
          openedAt: p.openedAt ? p.openedAt.toISOString().slice(0, 10) : null,
          kind: p.realEstateKind,
          areaSqm: p.areaSqm,
          address: p.address,
          builtYear: p.builtYear,
          details: (p.details as Record<string, unknown> | null) ?? null,
          value,
          balanceAsOf: latestBalanceDay(p.id),
          loan: loan ?? null,
          equity: round2(value - outstanding),
          ltv: value > 0 ? round2((outstanding / value) * 100) : null,
        };
      });

    const propertyValue = properties.reduce((s, p) => s + p.value, 0);
    const debt = loans.reduce((s, l) => s + l.remainingBalance, 0);
    return {
      properties,
      loans,
      totals: {
        propertyValue: round2(propertyValue),
        debt: round2(debt),
        equity: round2(propertyValue - debt),
      },
    };
  }

  /**
   * Fixed-rate annuity amortization. Falls back to a straight-line split when the
   * rate is zero. Uses the outstanding manual balance only as a sanity fallback;
   * the schedule itself is derived from the terms for a clean principal/interest split.
   */
  private amortize(loan: LoanAccount, fallbackBalance: number, now: Date): LoanAmortization | null {
    const principal = loan.loanOriginalPrincipal
      ? Number(loan.loanOriginalPrincipal.toString())
      : 0;
    const ratePct = loan.loanRatePct ? Number(loan.loanRatePct.toString()) : 0;
    const term = loan.loanTermMonths ?? 0;
    const start = loan.openedAt;
    // Without terms we cannot build a schedule; skip (a bare loan still counts as
    // debt in net worth via ValuationService, just not shown here).
    if (principal <= 0 || term <= 0 || !start) return null;

    const r = ratePct / 100 / 12;
    // Capital and interest only: no column on a loan account carries the borrower's
    // insurance, so the figure this schedule hands to `loanMonthly` is the annuity alone
    // while the mortgage simulator quotes the annuity plus the premium. The shared
    // function has the argument; nothing here has the value. See `loan.ts`.
    const { payment } = loanInstalment({ principal, ratePct, termMonths: term });

    // Walk the schedule month by month.
    let balance = principal;
    let principalCum = 0;
    let interestCum = 0;
    const startDate = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const schedule: AmortizationPoint[] = [
      { date: ymd(startDate), balance: round2(balance), principalCum: 0, interestCum: 0 },
    ];
    const monthsElapsed = clamp(monthsBetween(startDate, now), 0, term);

    let remainingBalance = principal;
    let paidPrincipal = 0;
    let paidInterest = 0;
    let currentPrincipal = 0;
    let currentInterest = 0;

    for (let m = 1; m <= term; m++) {
      const interest = balance * r;
      const principalPart = Math.min(payment - interest, balance);
      balance = Math.max(0, balance - principalPart);
      principalCum += principalPart;
      interestCum += interest;

      // The payment that falls in the current (next due) month gives the split.
      if (m === monthsElapsed + 1) {
        currentInterest = interest;
        currentPrincipal = principalPart;
      }
      if (m === monthsElapsed) {
        remainingBalance = balance;
        paidPrincipal = principalCum;
        paidInterest = interestCum;
      }
      // Yearly point (and the final one) for the chart.
      if (m % 12 === 0 || m === term) {
        const d = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + m, 1));
        schedule.push({
          date: ymd(d),
          balance: round2(balance),
          principalCum: round2(principalCum),
          interestCum: round2(interestCum),
        });
      }
    }
    if (monthsElapsed === 0) {
      remainingBalance = principal;
      paidPrincipal = 0;
      paidInterest = 0;
    }
    // If the loan is fully repaid, there is no next payment split.
    if (monthsElapsed >= term) {
      currentPrincipal = 0;
      currentInterest = 0;
    }

    const payoff = new Date(
      Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + term, 1),
    );
    const totalInterest = payment * term - principal;

    // Prefer the derived balance; if terms are missing/odd, fall back to the manual balance.
    const remaining = Number.isFinite(remainingBalance) ? remainingBalance : fallbackBalance;

    return {
      accountId: loan.id,
      name: loan.name,
      originalPrincipal: round2(principal),
      ratePct,
      termMonths: term,
      startDate: ymd(startDate),
      payoffDate: ymd(payoff),
      monthlyPayment: round2(payment),
      monthsElapsed,
      monthsRemaining: Math.max(0, term - monthsElapsed),
      remainingBalance: round2(remaining),
      paidPrincipal: round2(paidPrincipal),
      paidInterest: round2(paidInterest),
      totalInterest: round2(totalInterest),
      progressPct: round2((paidPrincipal / principal) * 100),
      currentPrincipal: round2(currentPrincipal),
      currentInterest: round2(currentInterest),
      schedule,
    };
  }
}

function monthsBetween(from: Date, to: Date): number {
  return (
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth())
  );
}
function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
