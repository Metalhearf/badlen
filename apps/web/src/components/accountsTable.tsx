import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ACCOUNT_CATEGORY, type AssetClass } from '@badlen/shared';
import { ASSET_CLASS_COLOR, categoryLabel } from '../lib/assetClasses';
import { IconArrowUp, IconArrowDown } from './icons';

type AccountSortKey = 'name' | 'category' | 'institution' | 'valueEur' | 'gainPct';
interface SortState {
  key: AccountSortKey;
  dir: 'asc' | 'desc';
}

/** Account category key + its label in the reader's language, from the type. */
export function accountCategory(type: string): { key: string; label: string } {
  const key = ACCOUNT_CATEGORY[type] ?? 'autre';
  return { key, label: categoryLabel(key) };
}

// Minimal shape the shared comparator needs; callers may pass richer rows.
interface SortableAccount {
  name: string;
  type: string;
  institution: string | null;
  valueEur: string;
  gainPct: number | null;
}

// Shared account sort state + comparator. `sortAccounts` returns a new sorted
// array so callers keep control of any filtering (e.g. archived rows).
export function useAccountSort(initial: SortState = { key: 'valueEur', dir: 'desc' }) {
  const [sort, setSort] = useState<SortState>(initial);

  const toggleSort = (key: AccountSortKey) =>
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' },
    );

  const sortAccounts = useCallback(
    <T extends SortableAccount>(list: T[]): T[] => {
      const dir = sort.dir === 'asc' ? 1 : -1;
      return [...list].sort((a, b) => {
        let cmp: number;
        if (sort.key === 'name') cmp = a.name.localeCompare(b.name);
        else if (sort.key === 'category')
          cmp = accountCategory(a.type).label.localeCompare(accountCategory(b.type).label);
        else if (sort.key === 'institution')
          cmp = (a.institution ?? '').localeCompare(b.institution ?? '');
        else if (sort.key === 'valueEur') cmp = Number(a.valueEur) - Number(b.valueEur);
        else cmp = (a.gainPct ?? -Infinity) - (b.gainPct ?? -Infinity);
        return cmp * dir;
      });
    },
    [sort],
  );

  return { sort, toggleSort, sortAccounts };
}

// Sortable table header cell. `className` carries the per-page alignment and
// padding (kept per page since the columns differ around the value/gain cells).
export function SortHeader({
  label,
  col,
  sort,
  onClick,
  className,
}: {
  label: string;
  col: AccountSortKey;
  sort: SortState;
  onClick: (k: AccountSortKey) => void;
  className?: string;
}) {
  const active = sort.key === col;
  return (
    <th className={`py-2.5 font-medium ${className ?? ''}`}>
      <button
        onClick={() => onClick(col)}
        className={`inline-flex items-center gap-1 hover:text-ink ${active ? 'text-ink' : ''}`}
      >
        {label}
        {active &&
          (sort.dir === 'asc' ? (
            <IconArrowUp width={12} height={12} />
          ) : (
            <IconArrowDown width={12} height={12} />
          ))}
      </button>
    </th>
  );
}

// Colored dot marking an account's asset class (identical across tables).
export function AccountColorDot({ assetClass }: { assetClass: AssetClass }) {
  return (
    <span
      className="mr-3 inline-block h-2 w-2 rounded-full align-middle"
      style={{ background: ASSET_CLASS_COLOR[assetClass] }}
    />
  );
}

// Badge shown on archived account rows.
export function ArchivedBadge() {
  const { t } = useTranslation('wealth');
  return (
    <span className="ml-2 rounded-full border border-line px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-ink-faint">
      {t('accountsCol.archivedBadge')}
    </span>
  );
}
