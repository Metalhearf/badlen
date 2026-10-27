import { clsx } from 'clsx';
import type { HTMLAttributes, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, type SelectOption } from './ui';
import { IconArrowUp, IconArrowDown, IconCaretUp } from './icons';

/**
 * The shape the money tables of this app take when their box is too narrow to be a table.
 *
 * The rule it exists to keep: **the amount is readable in full**. A table with a minimum
 * width puts the figure past the right edge of a phone inside a card that scrolls sideways
 * with nothing saying so. So the record turns the row on its side, the name and the amount
 * sharing the first line and the other columns dropping underneath in their reading order.
 *
 * Nothing here is a `<table>`, and nothing pretends to be one: a list of records is `<ul>`
 * and `<li>`, each figure carrying the name of the column it came from. A `<table>`
 * restyled with `display: block` drops the table roles in every browser that does it, and
 * the semantics then have to be written back by hand.
 */
export function RecordList({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {children}
    </ul>
  );
}

/**
 * One record: its name, its amount, and what the table's other columns said.
 *
 * `title` may wrap onto a second line, `amount` may not shrink and may not break: that
 * pair is what keeps a euro figure whole, fr-FR separating its thousands with a
 * non-breaking space.
 */
export function RecordCard({
  title,
  amount,
  meta,
  children,
  muted,
  indented,
  className,
  ...rest
}: Omit<HTMLAttributes<HTMLLIElement>, 'title'> & {
  title: ReactNode;
  amount: ReactNode;
  /** The secondary facts, under the pair above. */
  meta?: ReactNode;
  /** Anything the record also holds: the actions, an editor, a control. */
  children?: ReactNode;
  /** Archived, or otherwise still listed but no longer current. */
  muted?: boolean;
  /** Nested under a category header, like the indented rows of the grouped table. */
  indented?: boolean;
  className?: string;
}) {
  return (
    <li
      {...rest}
      className={clsx(
        'border-b border-line px-5 py-3 last:border-0',
        indented && 'pl-9',
        muted && 'opacity-55',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 break-words">{title}</div>
        <div className="shrink-0 whitespace-nowrap text-right">{amount}</div>
      </div>
      {/* `justify-between` and not a gap: a record carries at most two groups of
          secondary facts, what the row is and what it earned, and they belong under
          the two things above them. One group on its own simply stays on the left. */}
      {meta && (
        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-ink-faint">
          {meta}
        </div>
      )}
      {children}
    </li>
  );
}

/**
 * A figure the table would put under a column header, carrying that header with it where
 * only a screen reader hears it: the card cannot afford to print every column name, but a
 * number in a run of numbers is not a fact.
 */
export function RecordFact({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={clsx('whitespace-nowrap', className)}>
      <span className="sr-only">{label} </span>
      {children}
    </span>
  );
}

/**
 * The sort the column headers carry, for a list that has no column headers. The direction
 * is a button of its own rather than a second press on the same control, because a
 * dropdown that also toggles on re-selection is a gesture nobody discovers.
 */
export function SortMenu<K extends string>({
  options,
  value,
  dir,
  onChange,
  onToggleDir,
  className,
}: {
  options: SelectOption<K>[];
  value: K;
  dir: 'asc' | 'desc';
  onChange: (key: K) => void;
  onToggleDir: () => void;
  className?: string;
}) {
  const { t } = useTranslation('common');
  return (
    <div className={clsx('flex items-center gap-2', className)}>
      <span className="shrink-0 text-xs uppercase tracking-wider text-ink-faint">
        {t('sort.by')}
      </span>
      {/* Both 36px tall: this bar only exists on a screen driven by a thumb. */}
      <Select
        value={value}
        onChange={onChange}
        options={options}
        ariaLabel={t('sort.by')}
        buttonClassName="inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-[var(--radius-sm)] border bg-surface px-3 py-2 text-sm text-ink"
      />
      <button
        type="button"
        onClick={onToggleDir}
        aria-label={dir === 'asc' ? t('sort.toDescending') : t('sort.toAscending')}
        title={dir === 'asc' ? t('sort.ascending') : t('sort.descending')}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border text-ink-soft hover:bg-surface-2 hover:text-ink"
      >
        {dir === 'asc' ? (
          <IconArrowUp width={16} height={16} />
        ) : (
          <IconArrowDown width={16} height={16} />
        )}
      </button>
    </div>
  );
}

/** Which column a table is ordered by, and which way. */
export interface ColumnSort<K extends string> {
  key: K;
  dir: 'asc' | 'desc';
}

/** A sortable column header: pressed again, it turns the order round; a new column starts descending. */
export function ColumnHead<K extends string>({
  label,
  col,
  sort,
  onSort,
  className,
}: {
  label: string;
  col: K;
  sort: ColumnSort<K>;
  onSort: (next: (prev: ColumnSort<K>) => ColumnSort<K>) => void;
  className?: string;
}) {
  const active = sort.key === col;
  return (
    <th className={clsx('py-2.5 font-medium', className)} aria-sort={ariaSort(sort, col)}>
      <button
        type="button"
        onClick={() =>
          onSort((prev) =>
            prev.key === col
              ? { key: col, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
              : { key: col, dir: 'desc' },
          )
        }
        // `uppercase` again on the button: a browser drops the row's text-transform on a
        // form control, and five headers in sentence case beside one in capitals is a
        // header row that reads as a mistake.
        className={clsx(
          'inline-flex items-center gap-1 uppercase hover:text-ink',
          // A header is 16px of capitals: the whole sort control is the words, and a
          // thumb has nothing else to aim at. The floor goes on the button rather than
          // on the cell, since the cell is not what takes the tap.
          'pointer-coarse:min-h-9 pointer-coarse:min-w-9',
          active && 'text-ink',
        )}
      >
        {label}
        {active && (
          <IconCaretUp
            width={12}
            height={12}
            aria-hidden
            className={clsx('transition-transform', sort.dir === 'desc' && 'rotate-180')}
          />
        )}
      </button>
    </th>
  );
}

function ariaSort<K extends string>(
  sort: ColumnSort<K>,
  col: K,
): 'ascending' | 'descending' | 'none' {
  if (sort.key !== col) return 'none';
  return sort.dir === 'asc' ? 'ascending' : 'descending';
}
