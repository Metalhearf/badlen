import type { ContributionFrequency, CushionBand, GoalTrajectory } from '@badlen/shared';
import {
  amountRatio,
  compareAmounts,
  contributionsPerMonth,
  goalTrajectory,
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
 * `funded` is the plain sum of the linked accounts' values, honest because of the rule the
 * API enforces on the way in: an account funds at most one goal, so no euro appears in two
 * of these figures. `sumFunded` below is what proves it.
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
 * Every euro claimed by every goal, counted once. A function rather than a comment,
 * because `goals.test.ts` asserts that it never exceeds the value of the accounts
 * involved, even on a shared account.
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
 * The only place the web app divides one by the other, and that is the point: the cushion
 * card and the Synthèse tile both read this, so one reader cannot get two answers to one
 * question. A tile counting every liquid euro would answer a question the reader was never
 * asked, the product having asked which account funds the cushion.
 *
 * `covered` is null rather than zero when there is nothing to divide: zero months is a
 * statement about the reader's money, and a deleted link is not that statement. An
 * archived account still holds what it holds, so it still funds.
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

/** The slider's range: nothing, up to a year of expenses. */
export const CUSHION_MIN_MONTHS = 0;
export const CUSHION_MAX_MONTHS = 12;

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
 * One slider over a scale that is monthly where months matter and annual past two years:
 * positions 0 to 23 are 1 to 24 months, positions 24 to 51 are 3 to 30 years. A slider in
 * years cannot say "in eight months" and one in months cannot say "in 30 years".
 *
 * The API carries the same thirty-year ceiling as a `@Max` on `horizonMonths`, so a route
 * cannot accept a figure this control has no position for.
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
 * Whether a stored horizon is one this slider has no position for: past the ceiling, or
 * simply not on the scale, which a hand-written API call or an import can produce.
 *
 * `horizonPositionOf` clamps rather than inventing a position, which is right for the
 * handle and wrong on its own: the reader would see one figure and the database hold
 * another, and the difference would surface only once they saved and lost it. So the
 * stored value is left alone and the form says out loud that it is showing something else.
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
 * When the goal would be reached at the stated rhythm, if nothing else happened:
 * deliberately arithmetic and nothing more, assuming no return, no interest and no market
 * at all, which the screen says beside the date rather than leaving the reader to guess.
 *
 * Null when there is nothing to project.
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
 * The one thing a goal card says before any figure: where it is in its own life. Reached
 * wins over overdue, because a goal that was met and whose date has since passed is a goal
 * that was met.
 */
export function standingOf(goal: Goal, funding: Funding, today: Date): GoalStanding {
  if (funding.state !== 'under') return 'reached';
  if (goal.horizonMonths === null) return 'undated';
  const due = horizonDate(goal.horizonMonths, new Date(goal.createdAt));
  return due < monthStart(today) ? 'overdue' : 'running';
}

/** The month a dated goal falls due, counted from the day it was created. */
export function dueDate(goal: Goal): Date | null {
  if (goal.horizonMonths === null) return null;
  return horizonDate(goal.horizonMonths, new Date(goal.createdAt));
}

/** The first of the month a day falls in. Every horizon on this page is a month. */
function monthStart(day: Date): Date {
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
}

/** Whole months from one month to another, both read as the first of their month. */
function monthsBetween(from: Date, to: Date): number {
  return (
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth())
  );
}

/* -------------------------------------------------------------------------- */
/* Whether the stated rhythm lands on the stated date                         */
/* -------------------------------------------------------------------------- */

/**
 * Where the stated contributions land against the date the reader set: the one subtraction
 * the two halves of a goal have never been put through.
 *
 * `monthsToReach` says when the rhythm covers what is missing, counted from today;
 * `dueDate` says which month the reader asked for. Both are months, and `goalTrajectory`
 * is where the subtraction and its one threshold live, beside the cushion's own bands:
 * this is the half that decides whether there is a question to ask at all.
 *
 * Null wherever the subtraction has nothing to work on, and each null is a different
 * silence rather than a fourth state:
 *
 *  - a goal with no contribution cannot be projected at all, and inventing a trajectory
 *    for it would turn missing data into a judgement on the reader's plan;
 *  - a goal with no date has no second term;
 *  - a `reached` goal has nothing left to cover, and `monthsToReach` already returns null
 *    for it: its standing is the answer;
 *  - an `overdue` goal has been through its own date and answered the question the hard
 *    way, so a projection badge beside it would be asking it again.
 *
 * Which leaves exactly the goals still running, with a date and a rhythm, which is the
 * population the three states are about.
 */
export function trajectoryOf(goal: Goal, funding: Funding, today: Date): GoalTrajectory | null {
  if (goal.horizonMonths === null) return null;
  if (standingOf(goal, funding, today) !== 'running') return null;
  const projection = monthsToReach(goal, funding);
  if (projection === null) return null;
  const due = horizonDate(goal.horizonMonths, new Date(goal.createdAt));
  return goalTrajectory(projection, monthsBetween(monthStart(today), due), goal.horizonMonths);
}

/* -------------------------------------------------------------------------- */
/* The order the projects are read in                                         */
/* -------------------------------------------------------------------------- */

/** What presses first. Reached is last: it is the one standing that asks for nothing. */
const URGENCY: Record<GoalStanding, number> = {
  overdue: 0,
  running: 1,
  undated: 2,
  reached: 3,
};

/**
 * The projects in the order they ask to be read: what has slipped, then what falls due
 * soonest, then what carries no date, then what is done.
 *
 * Creation order says nothing about a plan, and a list in that order makes the reader
 * scan every row to find the one that slipped. Ties keep the order the API answered in,
 * `sort` being stable, so two undated projects never swap places between two renders.
 */
export function byUrgency(goals: Goal[], accounts: AccountRow[], today: Date): Goal[] {
  const rank = new Map(
    goals.map((goal) => {
      const due = dueDate(goal);
      return [
        goal.id,
        {
          standing: URGENCY[standingOf(goal, fundingOf(goal, accounts), today)],
          due: due === null ? null : due.getTime(),
        },
      ] as const;
    }),
  );
  return [...goals].sort((a, b) => {
    const left = rank.get(a.id)!;
    const right = rank.get(b.id)!;
    if (left.standing !== right.standing) return left.standing - right.standing;
    if (left.due !== null && right.due !== null) return left.due - right.due;
    return 0;
  });
}

/** The orders the reader can ask the projects to be read in. `urgency` is the default. */
export const GOAL_ORDERS = ['urgency', 'date', 'completion', 'standing'] as const;
export type GoalOrder = (typeof GOAL_ORDERS)[number];

/**
 * The projects in the order the reader picked, over the same three readings the rows
 * themselves are drawn from: `monthsToReach`, `fundingOf` and `standingOf`.
 *
 * Every criterion shares one tiebreak, the order the API answered in, which `sort` being
 * stable is enough to keep: two projects that compare equal never swap between renders.
 *
 * `date` is the date the rhythm reaches the target, not the date the reader set, and
 * `monthsToReach` has none for a project with no contribution or nothing left to cover.
 * Those go last rather than out of the list: a reader sorting by date is not asking for
 * a shorter list.
 */
export function orderGoals(
  goals: Goal[],
  accounts: AccountRow[],
  today: Date,
  order: GoalOrder,
): Goal[] {
  if (order === 'urgency') return byUrgency(goals, accounts, today);
  const key = new Map(
    goals.map((goal) => {
      const funding = fundingOf(goal, accounts);
      return [
        goal.id,
        {
          // No date to reach sorts after every date; months never come near the sentinel.
          months: monthsToReach(goal, funding) ?? Number.MAX_SAFE_INTEGER,
          // A target of zero has no ratio and is met by definition, so it reads as full.
          ratio: funding.ratio ?? 1,
          standing: URGENCY[standingOf(goal, funding, today)],
        },
      ] as const;
    }),
  );
  return [...goals].sort((a, b) => {
    const left = key.get(a.id)!;
    const right = key.get(b.id)!;
    if (order === 'completion') return right.ratio - left.ratio;
    if (order === 'standing') return left.standing - right.standing;
    return left.months - right.months;
  });
}
