import { ageDays } from './date';
import { fundingOf, standingOf, type Goal } from './goals';
import type { AccountRow } from './accounts';

/** A stated balance older than this is more likely forgotten than still right. */
const BALANCE_STALE_AFTER_DAYS = 90;

export type TodoKind = 'balances' | 'uncategorized' | 'recurring' | 'goals' | 'bank';

export interface TodoItem {
  kind: TodoKind;
  count: number;
  /** Where the thing is fixed. */
  to: string;
  /** What the count stands for, by name, where a kind has names; empty for a bare count. */
  names: string[];
}

export interface TodoInput {
  accounts: AccountRow[];
  goals: Goal[];
  uncategorized: number;
  /** Labels of the recurring charges whose price moved and that the reader has not dismissed. */
  recurringToConfirm: string[];
  /** Linked bank accesses ending soon, or already ended. */
  bankAccessEnding: number;
  today: Date;
}

export function staleBalances(accounts: AccountRow[], today: Date): AccountRow[] {
  return accounts.filter(
    (a) =>
      !a.archived &&
      a.balanceAsOf !== null &&
      ageDays(a.balanceAsOf, today) > BALANCE_STALE_AFTER_DAYS,
  );
}

function overdueGoals(goals: Goal[], accounts: AccountRow[], today: Date): Goal[] {
  return goals.filter((g) => standingOf(g, fundingOf(g, accounts), today) === 'overdue');
}

/** The open items, in the order a reader should take them; a kind with nothing to do is absent. */
export function todoItems(input: TodoInput, paths: Record<TodoKind, string>): TodoItem[] {
  const named: Record<TodoKind, string[]> = {
    bank: [],
    balances: staleBalances(input.accounts, input.today).map((a) => a.name),
    uncategorized: [],
    recurring: input.recurringToConfirm,
    goals: overdueGoals(input.goals, input.accounts, input.today).map((g) => g.name),
  };
  const counts: Record<TodoKind, number> = {
    bank: input.bankAccessEnding,
    balances: named.balances.length,
    uncategorized: input.uncategorized,
    recurring: named.recurring.length,
    goals: named.goals.length,
  };
  return (Object.keys(counts) as TodoKind[])
    .filter((kind) => counts[kind] > 0)
    .map((kind) => ({ kind, count: counts[kind], to: paths[kind], names: named[kind] }));
}

/** Linked bank accesses withdrawn, ended or ending within `warnMs`. */
export function endingBankAccesses(
  accounts: { linked: boolean; reconnect: boolean; validUntil: string | null }[],
  now: Date,
  warnMs: number,
): number {
  return accounts.filter(
    (a) =>
      a.linked &&
      (a.reconnect || (a.validUntil !== null && Date.parse(a.validUntil) - now.getTime() < warnMs)),
  ).length;
}
