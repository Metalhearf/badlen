import type { ContributionFrequency } from '@badlen/shared';
import {
  amountRatio,
  compareAmounts,
  contributionsPerMonth,
  multiplyToCents,
  progressRatio,
  subtractAmounts,
  sumAmounts,
  unitsToCover,
} from '@badlen/shared';
import type { AccountRow } from './accounts';

/** One goal as GET /goals answers it. Amounts are decimal strings, never numbers. */
export interface Goal {
  id: string;
  kind: 'cushion' | 'project';
  name: string;
  icon: string | null;
  targetAmount: string;
  monthlyExpenses: string | null;
  monthsCovered: number | null;
  horizonMonths: number | null;
  contributionAmount: string | null;
  contributionFrequency: ContributionFrequency | null;
  accountIds: string[];
  createdAt: string;
}

export interface GoalsResponse {
  cushion: Goal | null;
  goals: Goal[];
}

/* -------------------------------------------------------------------------- */
/* Funding                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * How a goal stands: what its accounts hold against what it is aiming at.
 *
 * `funded` is the plain sum of the linked accounts' values, and it is honest because
 * of the rule the API enforces on the way in: an account funds at most one goal, so
 * no euro appears in two of these figures. Nothing here compensates for a double
 * link, because there is no such thing to compensate for; `sumFunded` below is what
 * proves the sum of every goal never exceeds what the reader owns.
 */
export interface Funding {
  /** Euros the linked accounts hold, as a decimal string. */
  funded: string;
  /** What the goal is aiming at, as a decimal string. */
  target: string;
  /** Between 0 and 1, capped at 1 for the bar. Null when the target is zero. */
  ratio: number | null;
  /** Signed difference, funded minus target. */
  gap: string;
  state: 'over' | 'met' | 'under';
  /** The linked accounts that still exist, in the order the goal names them. */
  accounts: AccountRow[];
  /** Linked accounts that no longer exist, counted so the card can say so. */
  missing: number;
}

export function fundingOf(goal: Goal, accounts: AccountRow[]): Funding {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const linked = goal.accountIds.map((id) => byId.get(id));
  const found = linked.filter((a): a is AccountRow => a !== undefined);
  const funded = sumAmounts(found.map((a) => a.valueEur));
  const target = sumAmounts([goal.targetAmount]);
  const sign = compareAmounts(funded, target);
  return {
    funded,
    target,
    ratio: progressRatio(funded, target),
    gap: subtractAmounts(funded, target),
    // Exactly on target reads as met rather than over: "you are past your target by
    // 0 €" is not a sentence, and a reader who lands on the figure has hit it.
    state: sign > 0 ? 'over' : sign === 0 ? 'met' : 'under',
    accounts: found,
    missing: linked.length - found.length,
  };
}

/**
 * Every euro claimed by every goal, counted once.
 *
 * The check the whole page rests on, and the reason it is a function rather than a
 * comment: with one account per goal, this can never exceed the value of the accounts
 * involved, and `goals.test.ts` asserts exactly that on a shared account.
 */
export function sumFunded(goals: Goal[], accounts: AccountRow[]): string {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const values: string[] = [];
  for (const goal of goals) {
    for (const id of goal.accountIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const account = byId.get(id);
      if (account) values.push(account.valueEur);
    }
  }
  return sumAmounts(values);
}

/* -------------------------------------------------------------------------- */
/* The cushion's months, and what each band has to say                        */
/* -------------------------------------------------------------------------- */

/** What the cushion covers, and out of what. Amounts stay decimal strings. */
export interface CushionCoverage {
  /** The linked accounts against the target, as any goal is measured. */
  funding: Funding;
  /** What a month costs, as the cushion states it. */
  monthlyExpenses: string;
  /** The months the reader is aiming to hold. */
  target: number;
  /** The months the linked money really covers, to one decimal. Null below. */
  covered: number | null;
}

/**
 * How many months of expenses the cushion covers, from the money the reader named.
 *
 * The only place the web app divides one by the other, and that is the point of it. The
 * cushion card and the Synthèse tile both read this, so one reader cannot get two answers
 * to one question. They did: the tile divided every liquid euro by a month of expenses
 * and said 99 months while this page said 66,2, because the reader had linked one of his
 * two accounts. The product asks which account funds the cushion and holds him to one; a
 * tile counting the passbook he left out answers a question he was never asked.
 *
 * `covered` is null rather than zero when there is nothing to divide: no linked account
 * left, or a month that costs nothing. Zero months is a statement about the reader's
 * money, and a deleted link is not that statement. An archived account is not gone: it
 * still holds what it holds and still appears in the accounts list, so it still funds.
 */
export function cushionCoverage(cushion: Goal, accounts: AccountRow[]): CushionCoverage {
  const funding = fundingOf(cushion, accounts);
  const monthlyExpenses = cushion.monthlyExpenses ?? '0';
  return {
    funding,
    monthlyExpenses,
    target: cushion.monthsCovered ?? 0,
    covered: funding.accounts.length === 0 ? null : amountRatio(funding.funded, monthlyExpenses),
  };
}

export type CushionBand = 'exposed' | 'serene' | 'ample';

/** The slider's range, which is the owner's: nothing, up to a year of expenses. */
export const CUSHION_MIN_MONTHS = 0;
export const CUSHION_MAX_MONTHS = 12;

/**
 * Which band a number of months falls in.
 *
 * The two boundaries were stated as overlapping ranges (0 to 3, 3 to 9, 9 to 12), so
 * both had to be settled. Three months is reassuring and not alarming: the course's own
 * section on the reserve puts the intermediate situation at "3 to 9 months", so three is
 * the floor of being covered rather than the ceiling of being exposed. Nine is the top
 * of that same range, so it is still fine, and the "that is a lot" band starts above it.
 * Written as `< 3` and `> 9` for that reason, and asserted at 3 and at 9 in the tests.
 */
export function cushionBand(months: number): CushionBand {
  if (months < 3) return 'exposed';
  if (months > 9) return 'ample';
  return 'serene';
}

export const BAND_COLOR: Record<CushionBand, string> = {
  exposed: 'var(--negative)',
  serene: 'var(--positive)',
  ample: 'var(--c-cash)',
};

/* -------------------------------------------------------------------------- */
/* The horizon                                                                */
/* -------------------------------------------------------------------------- */

/**
 * One control for two questions, because a holiday and a retirement are not the same
 * question and a reader should not have to pick a mode before answering either.
 *
 * The two shapes offered were a slider over 0 to 24 months and an annual view over the
 * long end. Building both as separate controls would put a toggle in front of the
 * reader that answers nothing; building only one loses either the near end (a slider in
 * years cannot say "in eight months") or the far end (24 months cannot say "in 30
 * years"). So it is one slider over a scale that is monthly where months matter and
 * annual past two years: positions 0 to 23 are 1 to 24 months, positions 24 to 51 are
 * 3 to 30 years. The reader drags one handle and the label under it changes form.
 *
 * Thirty years is where the annual half stops, which is 360 months, and the API carries
 * the same ceiling as a `@Max` on `horizonMonths` so that a route cannot accept a figure
 * this control has no position for.
 */
export const HORIZON_STEPS = 24 + 28;

/** The number of months a slider position stands for. */
export function horizonMonthsAt(position: number): number {
  const p = Math.max(0, Math.min(HORIZON_STEPS - 1, Math.round(position)));
  return p < 24 ? p + 1 : (p - 24 + 3) * 12;
}

/** The slider position that lands on a stored number of months, or the nearest one. */
export function horizonPositionOf(months: number): number {
  if (months <= 24) return Math.max(0, months - 1);
  return Math.min(HORIZON_STEPS - 1, 24 + Math.round(months / 12) - 3);
}

/**
 * Whether a stored horizon is one this slider has no position for.
 *
 * The ceiling moved from 50 years to 30, so a goal saved under the older scale can hold
 * a figure past the last position, and `horizonPositionOf` clamps rather than inventing
 * a position for it. Clamping is the right thing for the handle and the wrong thing on
 * its own: the reader would see 30 years, the database would still hold 40, and the
 * difference would only surface once they saved and lost it.
 *
 * So the stored value is left alone, on disk and untouched by any migration, and the form
 * says out loud that it is showing something else. Nothing shortens a horizon except a
 * reader pressing save, which is a decision they took with the figure in front of them.
 * The same check catches a value that simply is not on the scale, 30 months for one,
 * which a hand-written API call or an import can produce just as easily.
 */
export function horizonIsOffScale(months: number): boolean {
  return horizonMonthsAt(horizonPositionOf(months)) !== months;
}

/** The month a horizon lands on, counted from `from`. */
export function horizonDate(months: number, from: Date): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/* -------------------------------------------------------------------------- */
/* What the optional contribution projects                                    */
/* -------------------------------------------------------------------------- */

/**
 * When the goal would be reached at the stated rhythm, if nothing else happened.
 *
 * Deliberately arithmetic and nothing more: the missing amount divided by what one
 * month of contributions comes to. It assumes no return, no interest and no market at
 * all, which is the only honest thing a projection on this page can assume, and the
 * screen says so beside the date rather than leaving the reader to guess.
 *
 * Null when there is nothing to project: no contribution, no rhythm, or a goal that is
 * already there.
 */
export function monthsToReach(goal: Goal, funding: Funding): number | null {
  if (!goal.contributionAmount || !goal.contributionFrequency) return null;
  const missing = subtractAmounts(funding.target, funding.funded);
  if (compareAmounts(missing, '0') <= 0) return null;
  const perMonth = multiplyToCents(
    goal.contributionAmount,
    String(contributionsPerMonth(goal.contributionFrequency)),
  );
  return unitsToCover(missing, perMonth);
}

/* -------------------------------------------------------------------------- */
/* What a goal looks like once its date is behind it                          */
/* -------------------------------------------------------------------------- */

export type GoalStanding = 'reached' | 'overdue' | 'running' | 'undated';

/**
 * The one thing a goal card says before any figure: where it is in its own life.
 *
 * Reached wins over overdue on purpose. A goal that was met and whose date has since
 * passed is a goal that was met; marking it late would be the application telling a
 * reader off for something they did.
 */
export function standingOf(goal: Goal, funding: Funding, today: Date): GoalStanding {
  if (funding.state !== 'under') return 'reached';
  if (goal.horizonMonths === null) return 'undated';
  const due = horizonDate(goal.horizonMonths, new Date(goal.createdAt));
  const thisMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  return due < thisMonth ? 'overdue' : 'running';
}

/** The month a dated goal falls due, counted from the day it was created. */
export function dueDate(goal: Goal): Date | null {
  if (goal.horizonMonths === null) return null;
  return horizonDate(goal.horizonMonths, new Date(goal.createdAt));
}
