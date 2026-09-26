import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router';
import { clsx } from 'clsx';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import { CATEGORY_ICON } from './icons';
import { categoryTabPath, categoryTabs, splitAccountsByCategory } from './accounts/categories';

/**
 * The categories of the wealth section, nested one level under its entry. Only the
 * categories: the accounts under them would be a dozen more rows in a column that
 * already scrolls.
 */
export function WealthCategories({ onNavigate }: { onNavigate?: () => void }) {
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  /* `Array.isArray` and not `?? []`: this list is part of the shell, so an answer that is
     not the array expected here must leave the reader their navigation rather than take
     the whole app down with it. */
  const split = useMemo(
    () => splitAccountsByCategory(Array.isArray(accounts) ? accounts : []),
    [accounts],
  );
  const groups = [...split.assets, ...split.liabilities];
  if (groups.length === 0) return null;

  return (
    <div className="ml-3 flex flex-col gap-0.5 border-l border-line pl-2">
      {groups.map((group) => {
        const Icon = CATEGORY_ICON[group.key] ?? CATEGORY_ICON.autre!;
        /* Always the category, never the one account inside it, even when a category
           holds only one: a destination that changes shape with the data is one the
           reader cannot learn. */
        /* Every category under the one address shape, real estate included: it has a
           screen of its own (see `RealEstate`) but not a path of its own. */
        const href = categoryTabPath(group.key, categoryTabs(group.key)[0]!.slug);
        return (
          <NavLink
            key={group.key}
            to={href}
            onClick={onNavigate}
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-2 rounded-[var(--radius-sm)] px-3 py-1.5 text-[0.8rem] transition-colors pointer-coarse:min-h-11',
                isActive
                  ? 'bg-brand-soft font-medium text-brand'
                  : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
              )
            }
          >
            <Icon width={15} height={15} className="shrink-0" />
            <span className="flex-1 truncate">{group.label}</span>
          </NavLink>
        );
      })}
    </div>
  );
}
