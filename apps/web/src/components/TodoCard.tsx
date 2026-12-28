import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import type { GoalsResponse } from '../lib/goals';
import { endingBankAccesses, todoItems, type TodoKind } from '../lib/todo';
import { ACCOUNTS_OPERATIONS_PATH, ACCOUNTS_PATH } from '../lib/wealthAddress';
import { SYNCS_PATH, WARN_MS, useBankSync } from './BankSync';

const PATHS: Record<TodoKind, string> = {
  balances: ACCOUNTS_PATH,
  uncategorized: `${ACCOUNTS_OPERATIONS_PATH}?sans-categorie=1`,
  recurring: '/budget',
  goals: '/objectifs',
  bank: SYNCS_PATH,
};

/**
 * What needs the reader's hand, drawn from answers other screens already ask for, under
 * the keys they use so nothing is fetched twice. It is null while any answer is missing
 * or when nothing is open: a tile that says "all clear" every day teaches the reader to
 * stop looking at the overview.
 */
export function useTodoItems() {
  const accounts = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const goals = useQuery({
    queryKey: qk.goals(),
    queryFn: () => api.get<GoalsResponse>('/goals'),
  });
  const uncategorized = useQuery({
    queryKey: qk.transactions('uncategorized'),
    queryFn: () => api.get<{ total: number }>('/transactions?uncategorized=true&limit=1'),
  });
  const budget = useQuery({
    queryKey: qk.budget('1y', 'all', 'projections'),
    queryFn: () =>
      api.get<{ recurring: { previous?: string; dismissed?: boolean }[] }>('/budget?window=1y'),
  });
  const bank = useBankSync();

  if (!accounts.data || !goals.data || !uncategorized.data || !budget.data) return null;

  const now = new Date();
  const items = todoItems(
    {
      accounts: accounts.data,
      goals: goals.data.goals,
      uncategorized: uncategorized.data.total,
      recurringToConfirm: budget.data.recurring.filter((r) => r.previous && !r.dismissed).length,
      bankAccessEnding: endingBankAccesses(bank.data?.accounts ?? [], now, WARN_MS),
      today: now,
    },
    PATHS,
  );
  return items.length === 0 ? null : items;
}

export function TodoList({ items }: { items: NonNullable<ReturnType<typeof useTodoItems>> }) {
  const { t } = useTranslation('wealth');
  return (
    <ul className="flex flex-col divide-y divide-line">
      {items.map((item) => (
        <li key={item.kind}>
          <Link
            to={item.to}
            className="flex items-center justify-between gap-4 py-2 text-sm text-ink hover:text-accent pointer-coarse:min-h-11"
          >
            <span>{t(`dashboard.todo.${item.kind}`, { count: item.count })}</span>
            <span aria-hidden="true" className="text-ink-faint">
              →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
