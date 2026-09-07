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
 * Whether this loan has an amortization at all: a principal, a term and a day to start.
 *
 * The one owner of that question, and it is asked twice from two directions. `amortize`
 * below skips a loan it says no to, and `wouldStrandAFinancedProperty` further down reads
 * it to refuse a change that would turn a yes into a no on a loan that funds a property,
 * since a property whose loan has no schedule is valued as if its debt were repaid. Two
 * restatements of the same condition would agree today and part company the day one of
 * them gains a term -- so there is one, read from both, and the refusal follows a
 * condition added here without anyone having to remember it.
 */
function carriesSchedule<
  T extends {
    loanOriginalPrincipal: { toString(): string } | null;
    loanTermMonths: number | null;
    openedAt: Date | null;
  },
>(loan: T): loan is T & { openedAt: Date } {
  const principal = loan.loanOriginalPrincipal ? Number(loan.loanOriginalPrincipal.toString()) : 0;
  return principal > 0 && (loan.loanTermMonths ?? 0) > 0 && loan.openedAt !== null;
}

/** The three columns a schedule is made of, which is all the ARRIVAL state is read for. */
interface ScheduleTerms {
  loanOriginalPrincipal: { toString(): string } | null;
  loanTermMonths: number | null;
  openedAt: Date | null;
}

/**
 * The loan as it stands TODAY: its terms, whether it is still on record, and what it owes.
 *
 * Two types and not one, and the asymmetry is the rule. The departure state has to know
 * whether there is a true figure to protect, and an archived loan has none -- it has
 * already left `computeForUser` below, so the property it funds is already valued as if
 * its debt were repaid. The arrival state is read for the schedule and nothing else, which
 * is what makes it impossible for this rule to refuse an archiving: `archivedAt` is not a
 * field the arrival state has.
 */
interface LoanToday extends ScheduleTerms {
  archivedAt: Date | null;
  /**
   * What net worth actually subtracts for this loan: its latest stated balance.
   *
   * The figure and not the schedule, because the figure is what the disagreement is
   * made of. `ValuationService` counts this balance and `syncLoanBalance` writes it from
   * the amortization; a loan whose reader has stated zero, or has stated nothing at all,
   * contributes nothing to any total, so there is no debt for a property to lose and
   * nothing for the rule below to protect.
   *
   * Signed as the reader stated it, and weighed by its distance from zero. Net worth
   * subtracts `bal.abs()`, so a debt written `-142350.50` -- which the balance form
   * accepts by design, `AddBalanceDto.balance` being signed for exactly that -- counts
   * every bit as much as the same figure written positive. Zero is the only balance that
   * counts for nothing.
   */
  latestBalanceEur: number;
}

/**
 * The property a loan funds, as far as this rule cares: nothing, or a day it was closed.
 *
 * `null` for a loan that funds none, for a link to an account that has been deleted, and
 * for a link into another reader's data -- three ways of having no property, and the
 * rule is the same for all three because there is then no net worth to falsify. The
 * caller resolves the link; only the archiving is read here, since `RealEstateService`
 * below drops an archived property from the page that would have shown it.
 */
export type FundedProperty = { archivedAt: Date | null } | null;

/**
 * Whether the property this loan funds is valued WITH a debt as things stand: there is a
 * live property, the loan is still on record, it has a schedule, and something is owed.
 *
 * Four conditions and every one of them is about a figure being right TODAY, because that
 * is the only thing worth protecting. An archived loan has left the real-estate page, so
 * the property it funds is already computed as if the debt were repaid -- there is nothing
 * true left to lose, and a refusal there would only trap the reader in the state the rule
 * exists to leave.
 *
 * "Something is still owed" is the narrow half. A settled loan falsifies nothing: net worth
 * subtracts zero for it either way, so the two screens cannot come to disagree and there is
 * nothing to refuse. A reader who has stated their loan repaid therefore gets the removal
 * back, without having been told to.
 *
 * Zero, and not "anything not positive": the figure is weighed the way net worth weighs
 * it, by its distance from zero. Read as `<= 0`, a reader who states their mortgage as
 * `-142350.50` was taken for a reader who had paid it off, and the removal they were then
 * offered stranded a property whose debt the totals went on subtracting -- the very
 * disagreement below.
 */
function valuesItsPropertyWithItsDebt(loan: LoanToday, funds: FundedProperty): boolean {
  if (funds === null || funds.archivedAt !== null) return false;
  if (loan.archivedAt !== null) return false;
  if (Math.abs(loan.latestBalanceEur) === 0) return false;
  return carriesSchedule(loan);
}

/** Whether the terms a change leaves behind strand a live property. */
function strandsAFinancedProperty(terms: ScheduleTerms, funds: FundedProperty): boolean {
  if (funds === null || funds.archivedAt !== null) return false;
  return !carriesSchedule(terms);
}

/**
 * THE RULE, in the one form a guard on a single row can actually hold: emptying a loan's
 * schedule must not leave a property it still owes on valued as if its debt were repaid.
 *
 * Not the wider invariant, and the difference is deliberate. "A financed property must
 * never be valued as if its debt were repaid" is a property of the RELATION between two
 * accounts: it is reachable from the property's side as much as from the loan's -- closing
 * the property and reopening it gets there -- so no check on one row's mutation can hold
 * it, and the one that tried refused a reader closing a repaid loan while telling them to
 * archive the property, which is a step towards the defect rather than away from it. What
 * this holds instead is the emptying of a schedule, which is the door the defect was found
 * through and which no reader needs: a start day gets corrected, never removed.
 *
 * So no archiving is ever refused here, and the types are what guarantee it: the arrival
 * state is `ScheduleTerms`, which has no `archivedAt` to read. The loan's own archived
 * state is read on the departure side alone, and only to ask whether there is still a
 * figure worth protecting.
 *
 * Asked of the state the change LEAVES, and not of the field it touched. The schedule needs
 * a principal, a term and a start day, so guarding the day alone left the other two open
 * onto the same wrong figure; the state goes in and the question is asked once.
 *
 * What it protects is a figure that is RIGHT TODAY, hence the two states and the two
 * halves. A property already valued as if its debt were repaid goes on being editable --
 * refusing every change to it would trap the reader in the very state the rule exists to
 * leave -- a loan that funds nothing yet is free of all of it, which is what lets the
 * property dialog create a mortgage in two requests, and so is a loan with nothing left
 * to repay, which has no debt to lose. On the arrival side the question is whether a LIVE
 * property is left stranded, so detaching the loan and emptying it in the same request is
 * allowed: nothing is left to strand. All of that falls out of the two questions rather
 * than being written for.
 *
 * The one owner of that decision, read by `AccountsService.patch` to refuse and by
 * `ValuationService` to tell the browser a removal would be refused before it offers it.
 * Two restatements would agree today and part company at the next column.
 */
export function wouldStrandAFinancedProperty(
  before: { loan: LoanToday; funds: FundedProperty },
  after: { loan: ScheduleTerms; funds: FundedProperty },
): boolean {
  return (
    valuesItsPropertyWithItsDebt(before.loan, before.funds) &&
    strandsAFinancedProperty(after.loan, after.funds)
  );
}

/**
 * Whether taking this loan's start day away would be refused by the rule above.
 *
 * The question the opening-date card needs answered before it draws a removal, asked of
 * the same owner the route refuses with, so the button offered and the request accepted
 * cannot come apart. Nothing else about the loan changes: one day out, everything else
 * as it stands.
 */
export function removingOpenedAtStrandsProperty(loan: LoanToday, funds: FundedProperty): boolean {
  return wouldStrandAFinancedProperty(
    { loan, funds },
    { loan: { ...loan, openedAt: null }, funds },
  );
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
    // Without terms we cannot build a schedule; skip (a bare loan still counts as
    // debt in net worth via ValuationService, just not shown here).
    if (!carriesSchedule(loan)) return null;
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
      startDate: ymd(start),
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
