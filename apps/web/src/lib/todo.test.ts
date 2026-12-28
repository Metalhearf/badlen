// @vitest-environment node
// Intent: the overview's To-do card lists stale balances, uncategorised transactions,
// recurring expenses to confirm, overdue goals and ending bank access, each with where it is fixed.
import { describe, expect, it } from 'vitest';
import type { AccountRow } from './accounts';
import type { Goal } from './goals';
import { endingBankAccesses, todoItems, staleBalances, type TodoKind } from './todo';

const today = new Date('2026-12-28T12:00:00.000Z');
const paths: Record<TodoKind, string> = {
  balances: '/a',
  uncategorized: '/b',
  recurring: '/c',
  goals: '/d',
  bank: '/e',
};

const account = (id: string, patch: Partial<AccountRow> = {}): AccountRow =>
  ({
    id,
    name: id,
    type: 'savings',
    assetClass: 'cash',
    valueEur: '1000.00',
    archived: false,
    balanceAsOf: null,
    ...patch,
  }) as AccountRow;

const goal = (patch: Partial<Goal> = {}): Goal => ({
  id: 'g',
  kind: 'project',
  name: 'Trip',
  icon: null,
  targetAmount: '3000.00',
  monthlyExpenses: null,
  monthsCovered: null,
  horizonMonths: 3,
  contributionAmount: null,
  contributionFrequency: null,
  accountIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

const none = {
  accounts: [],
  goals: [],
  uncategorized: 0,
  recurringToConfirm: [],
  bankAccessEnding: 0,
  today,
};

describe('todoItems', () => {
  it('is empty when nothing needs doing', () => {
    expect(todoItems(none, paths)).toEqual([]);
  });

  it('lists each open kind with its count and its destination, and leaves the rest out', () => {
    const items = todoItems(
      {
        ...none,
        accounts: [account('old', { balanceAsOf: '2026-06-01' })],
        goals: [goal()],
        uncategorized: 12,
        recurringToConfirm: ['Netflix', 'Spotify'],
        bankAccessEnding: 1,
      },
      paths,
    );
    expect(items).toEqual([
      { kind: 'bank', count: 1, to: '/e', names: [] },
      { kind: 'balances', count: 1, to: '/a', names: ['old'] },
      { kind: 'uncategorized', count: 12, to: '/b', names: [] },
      { kind: 'recurring', count: 2, to: '/c', names: ['Netflix', 'Spotify'] },
      { kind: 'goals', count: 1, to: '/d', names: ['Trip'] },
    ]);
  });

  it('counts a goal as overdue only once its date has passed unreached', () => {
    const funded = account('livret', { valueEur: '5000.00' });
    const items = todoItems(
      {
        ...none,
        accounts: [funded],
        goals: [
          goal({ id: 'met', accountIds: ['livret'] }),
          goal({ id: 'ahead', horizonMonths: 36 }),
        ],
      },
      paths,
    );
    expect(items).toEqual([]);
  });
});

describe('staleBalances', () => {
  it('flags a stated balance older than 90 days, not one of 90 days or less', () => {
    const rows = [
      account('old', { balanceAsOf: '2026-09-28' }),
      account('edge', { balanceAsOf: '2026-09-29' }),
    ];
    expect(staleBalances(rows, today).map((a) => a.id)).toEqual(['old']);
  });

  it('ignores archived accounts and accounts with no stated balance', () => {
    const rows = [
      account('closed', { balanceAsOf: '2025-01-01', archived: true }),
      account('lines', { balanceAsOf: null }),
    ];
    expect(staleBalances(rows, today)).toEqual([]);
  });
});

describe('endingBankAccesses', () => {
  const week = 7 * 86_400_000;
  const at = (ms: number) => new Date(today.getTime() + ms).toISOString();
  const row = (
    patch: Partial<{ linked: boolean; reconnect: boolean; validUntil: string | null }>,
  ) => ({
    linked: true,
    reconnect: false,
    validUntil: at(60 * 86_400_000),
    ...patch,
  });

  it('counts accesses that ended, were withdrawn or end within the warning, not far ones or unlinked ones', () => {
    const rows = [
      row({ validUntil: at(-week) }),
      row({ reconnect: true }),
      row({ validUntil: at(week) }),
      row({}),
      row({ linked: false, validUntil: at(week) }),
    ];
    expect(endingBankAccesses(rows, today, 2 * week)).toBe(3);
  });
});
