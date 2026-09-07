import { Injectable } from '@nestjs/common';
import { accountCategoryOf, loanInstalment } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ymd } from '../common/date-utc';
import { round2 } from '../common/num';
import type {
  AmortizationPoint,
  LoanRow,
  LoanSchedule,
  PropertyRow,
  RealEstateResponse,
} from './dto';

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
 * Whether this loan has a schedule at all: a principal, a term and a day to start.
 *
 * The one owner of that question, and the ONLY thing that hangs on it is whether
 * `LoanSchedule` is built -- never whether the loan is listed, and never what it owes.
 * Six gestures a reader is entitled to make turn a yes into a no here (emptying the
 * start day, the principal or the term; archiving the loan; archiving the property and
 * reactivating it; typing terms with no start day and then stating a balance), and every
 * one of them used to read as "this loan does not exist and owes nothing".
 */
function carriesSchedule(loan: {
  loanOriginalPrincipal: { toString(): string } | null;
  loanTermMonths: number | null;
  openedAt: Date | null;
}): boolean {
  const principal = loan.loanOriginalPrincipal ? Number(loan.loanOriginalPrincipal.toString()) : 0;
  return principal > 0 && (loan.loanTermMonths ?? 0) > 0 && loan.openedAt !== null;
}

/**
 * Real-estate and mortgage view: what each property is worth, what each loan owes, and
 * the amortization the loan's terms imply.
 *
 * WHO ANSWERS THE DEBT. The balance the reader stated, always -- the same figure
 * `ValuationService` subtracts from net worth. The schedule this service reconstructs is
 * a MODEL: it answers the principal/interest split, the payoff day, the progress bar and
 * the chart, and it answers no total. Reading it as the debt instead put three different
 * figures for one reader's borrowings on three screens of one application, the lowest of
 * them 45 831,43 short (see `LoanRow`), and the direction of the error is not an
 * accident: the model cannot know about a repayment made ahead of schedule, an
 * outstanding balance the reader typed by hand, or terms they never filled in. A model
 * does not replace a datum, and it certainly does not do so in silence.
 */
@Injectable()
export class RealEstateService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * ARCHIVED ACCOUNTS COUNT HERE, and that is this service's half of an agreement.
   *
   * `ValuationService` reads every account of the reader, archived included, and goes on
   * subtracting an archived loan's stated balance from net worth -- archiving is a shelf,
   * not a settlement, and a reader who has repaid a loan says so with a balance of zero.
   * Filtering the archived out here therefore did not make the debt smaller anywhere it
   * was counted: it made this page unable to see it. Archiving a mortgage dropped it from
   * `loans`, the property it funds lost its `loan` and showed its full value as equity,
   * while /patrimoine kept subtracting the debt -- one of the six doors onto that
   * disagreement, and the only one no reading of a single row could ever have closed.
   *
   * So the perimeter is the same on both sides and the rows say which are archived, the
   * way the account table has always marked them.
   */
  async computeForUser(userId: string): Promise<RealEstateResponse> {
    const accounts = await this.prisma.account.findMany({
      where: { userId, type: { in: ['real_estate', 'loan'] } },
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
    const loans: LoanRow[] = accounts
      .filter((a) => a.type === 'loan')
      .map((l) => {
        const loan = l as unknown as LoanAccount;
        return {
          accountId: loan.id,
          name: loan.name,
          archived: (l.archivedAt ?? null) !== null,
          // The datum. Signed as the reader stated it and weighed by its distance from
          // zero, exactly as net worth weighs it (`bal.abs()`): the balance form is
          // signed by design, so a mortgage typed `-180000` owes 180 000 here too.
          remainingBalance: round2(Math.abs(latestBalance(loan.id))),
          balanceAsOf: latestBalanceDay(loan.id),
          originalPrincipal: round2(
            loan.loanOriginalPrincipal ? Number(loan.loanOriginalPrincipal.toString()) : 0,
          ),
          ratePct: loan.loanRatePct ? Number(loan.loanRatePct.toString()) : 0,
          termMonths: loan.loanTermMonths,
          startDate: loan.openedAt ? ymd(loan.openedAt) : null,
          schedule: this.scheduleOf(loan, now),
        };
      });

    const properties: PropertyRow[] = accounts
      .filter((a) => a.type === 'real_estate')
      .map((p) => {
        const value = latestBalance(p.id);
        // A loan links to the property it funds via linkedAccountId.
        const loan =
          loans.find((ln) => {
            const src = accounts.find((la) => la.id === ln.accountId);
            return src?.linkedAccountId === p.id;
          }) ?? null;
        // What that loan owes, which is the reader's figure and not the schedule's.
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
          archived: (p.archivedAt ?? null) !== null,
          value,
          balanceAsOf: latestBalanceDay(p.id),
          loan,
          equity: round2(value - outstanding),
          ltv: value > 0 ? round2((outstanding / value) * 100) : null,
        };
      });

    /* The two perimeters of the tiles, and the reason they differ.

       The VALUE is the walls this page lists: paper real estate is a category of its own
       since 2026-09-05, and which properties those are is asked of `accountCategoryOf`
       rather than restated here, so the heading of the page and the tile under it cannot
       come to disagree by a thousand euros the way they once did.

       The DEBT is EVERY loan, because what a reader owes does not depend on the nature of
       what it funded. Narrowing it to the walls' own loans is what left a SCPI bought on
       credit owing 36 000 on no screen at all: the tile skipped it as paper, and the page
       drew no card for it either, since the SCPI was in `properties` and carried it. */
    const walls = properties.filter(
      (p) => accountCategoryOf({ type: 'real_estate', realEstateKind: p.kind }) !== 'papier',
    );
    const propertyValue = walls.reduce((s, p) => s + p.value, 0);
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
   * Fixed-rate annuity amortization, or null when the terms cannot build one.
   *
   * Falls back to a straight-line split when the rate is zero. Reads NOTHING the reader
   * stated about the outstanding balance: this is the model, `LoanRow.remainingBalance`
   * is the datum, and the whole point of the two apart is that neither can quietly
   * answer for the other.
   */
  private scheduleOf(loan: LoanAccount, now: Date): LoanSchedule | null {
    // Without a principal, a term and a start day there is no schedule to build. The loan
    // is still listed and still owes what the reader stated: it has no split, no payoff
    // day and no progress, and that is all this null means.
    if (!carriesSchedule(loan) || !loan.openedAt) return null;
    const principal = Number(loan.loanOriginalPrincipal!.toString());
    const ratePct = loan.loanRatePct ? Number(loan.loanRatePct.toString()) : 0;
    const term = loan.loanTermMonths!;
    const start = loan.openedAt;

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
    const points: AmortizationPoint[] = [
      { date: ymd(startDate), balance: round2(balance), principalCum: 0, interestCum: 0 },
    ];
    const monthsElapsed = clamp(monthsBetween(startDate, now), 0, term);

    let modelledBalance = principal;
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
        modelledBalance = balance;
        paidPrincipal = principalCum;
        paidInterest = interestCum;
      }
      // Yearly point (and the final one) for the chart.
      if (m % 12 === 0 || m === term) {
        const d = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + m, 1));
        points.push({
          date: ymd(d),
          balance: round2(balance),
          principalCum: round2(principalCum),
          interestCum: round2(interestCum),
        });
      }
    }
    if (monthsElapsed === 0) {
      modelledBalance = principal;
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

    return {
      payoffDate: ymd(payoff),
      monthlyPayment: round2(payment),
      monthsElapsed,
      monthsRemaining: Math.max(0, term - monthsElapsed),
      modelledBalance: round2(modelledBalance),
      paidPrincipal: round2(paidPrincipal),
      paidInterest: round2(paidInterest),
      totalInterest: round2(totalInterest),
      progressPct: round2((paidPrincipal / principal) * 100),
      currentPrincipal: round2(currentPrincipal),
      currentInterest: round2(currentInterest),
      points,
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
