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
import { Card } from './ui';

const PATHS: Record<TodoKind, string> = {
  balances: ACCOUNTS_PATH,
  uncategorized: `${ACCOUNTS_OPERATIONS_PATH}?sans-categorie=1`,
  recurring: '/budget',
  goals: '/objectifs',
  bank: SYNCS_PATH,
};

/**
 * What needs the reader's hand, drawn from answers other screens already ask for, under
 * the keys they use so nothing is fetched twice. It draws nothing while any answer is
 * missing or when nothing is open: a card that says "all clear" every day teaches the
 * reader to stop looking at the overview.
 */
export function TodoCard({ className }: { className?: string }) {
  const { t } = useTranslation('wealth');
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
  if (items.length === 0) return null;

  return (
    <Card
      className={`flex flex-col gap-3 lg:flex-row lg:items-baseline lg:gap-8 ${className ?? ''}`}
    >
      <h2 className="font-display text-lg tracking-tight lg:shrink-0">
        {t('dashboard.todo.title')}
      </h2>
      <ul className="flex flex-col divide-y divide-line lg:grid lg:flex-1 lg:grid-cols-[repeat(auto-fill,minmax(26rem,1fr))] lg:gap-x-8 lg:divide-y-0">
        {items.map((item) => (
          <li key={item.kind}>
            <Link
              to={item.to}
              className="flex items-center justify-between gap-4 py-2.5 text-sm text-ink hover:text-accent pointer-coarse:min-h-11 lg:justify-start lg:gap-2"
            >
              <span>{t(`dashboard.todo.${item.kind}`, { count: item.count })}</span>
              <span aria-hidden="true" className="text-ink-faint">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
