import type { ContributionFrequency, CushionBand, GoalTrajectory } from '@badlen/shared';
import {
  amountRatio,
  compareAmounts,
  goalTrajectory,
  horizonDate,
  progressRatio,
  subtractAmounts,
  sumAmounts,
  monthsToCover,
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
 * How a goal stands: what its accounts hold against its target. `funded` is a plain sum,
 * honest because an account funds at most one goal (the API enforces it; `sumFunded`
 * proves it).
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
    // Exactly on target is met, not "past your target by 0 €".
    state: sign > 0 ? 'over' : sign === 0 ? 'met' : 'under',
    accounts: found,
    missing: linked.length - found.length,
  };
}

/** Every euro claimed by every goal, counted once; `goals.test.ts` holds it under the accounts' value. */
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
 * How many months of expenses the cushion covers, from the money the reader named: the
 * one place the web divides the two, read by the cushion card and the Synthèse tile.
 * `covered` is null, not zero, when nothing is linked; an archived account still funds.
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
 * One slider for a holiday and a retirement: positions 0 to 23 are 1 to 24 months,
 * 24 to 51 are 3 to 30 years. The API's `@Max` on `horizonMonths` is the same ceiling.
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
 * Whether a stored horizon has no slider position (past the ceiling, or off the scale,
 * from an API call or an import). The value is left alone and the form says it shows
 * another, rather than losing it on save.
 */
export function horizonIsOffScale(months: number): boolean {
  return horizonMonthsAt(horizonPositionOf(months)) !== months;
}

/* -------------------------------------------------------------------------- */
/* What the optional contribution projects                                    */
/* -------------------------------------------------------------------------- */

/**
 * When the goal would be reached at the stated rhythm, assuming no return at all, as the
 * screen says beside the date. Null when there is nothing to project.
 */
export function monthsToReach(goal: Goal, funding: Funding): number | null {
  if (!goal.contributionAmount || !goal.contributionFrequency) return null;
  // Held money only comes from linked accounts, so with none the stated rhythm is never
  // counted and the projection would start again from zero every day, sliding into "late".
  if (funding.accounts.length === 0) return null;
  const missing = subtractAmounts(funding.target, funding.funded);
  if (compareAmounts(missing, '0') <= 0) return null;
  return monthsToCover(missing, goal.contributionAmount, goal.contributionFrequency);
}

/* -------------------------------------------------------------------------- */
/* What a goal looks like once its date is behind it                          */
/* -------------------------------------------------------------------------- */

export type GoalStanding = 'reached' | 'overdue' | 'running' | 'undated';

/** Where a goal is in its own life. Reached beats overdue: a goal met is met. */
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

/**
 * Whole months between the month a goal was created in and the month of `today`. A stored
 * horizon counts from creation, so what the dialog shows from today is that horizon less
 * this, and what it saves is the months chosen plus this.
 */
export function monthsElapsed(goal: Goal, today: Date): number {
  return Math.max(0, monthsBetween(monthStart(new Date(goal.createdAt)), monthStart(today)));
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
 * Where the stated contributions land against the date the reader set (`goalTrajectory`
 * holds the threshold). Null without a contribution (no judgement on missing data),
 * without a date, once reached, or once overdue: only running goals with a date and a
 * rhythm are judged.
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

/** What presses first; reached asks for nothing, so it is last. */
const URGENCY: Record<GoalStanding, number> = {
  overdue: 0,
  running: 1,
  undated: 2,
  reached: 3,
};

/**
 * The projects in the order they ask to be read: slipped, soonest due, undated, done.
 * Ties keep the API's order (`sort` is stable).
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
 * The projects in the reader's chosen order, from `monthsToReach`, `fundingOf` and
 * `standingOf`; ties keep the API's order. By `date`, the date the rhythm reaches the
 * target, projects with none go last rather than out.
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
          months: monthsToReach(goal, funding) ?? Number.MAX_SAFE_INTEGER,
          // A target of zero has no ratio and is met by definition.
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
