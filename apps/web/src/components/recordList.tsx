import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, type SelectOption } from './ui';
import { IconArrowUp, IconArrowDown } from './icons';

/**
 * The shape the money tables of this app take when their box is too narrow to be
 * a table.
 *
 * The rule the whole thing exists to keep: **the amount is readable in full**. A
 * table with a minimum width puts the figure past the right edge of a phone, inside
 * a card that scrolls sideways with nothing on screen saying so, and a reader meets
 * their own balance as "285 0". So the record turns the row on its side. The name
 * and the amount share the first line, the name taking whatever is left and the
 * amount taking exactly what it needs; everything the table said in its other
 * columns drops underneath, in the reading order the columns had.
 *
 * Nothing here is a `<table>`, and nothing here pretends to be one. A list of
 * records is a list: `<ul>` and `<li>`, with each figure carrying the name of the
 * column it came from for a reader who hears the row rather than sees it. The
 * alternative, a `<table>` restyled with `display: block`, drops the table roles in
 * every browser that does it, and then the semantics have to be written back by
 * hand on top of markup that no longer matches them.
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
 * `title` may wrap onto a second line, `amount` may not shrink and may not break:
 * that pair of rules is what keeps a euro figure whole, since fr-FR separates its
 * thousands with a non-breaking space and the number is one unbreakable word.
 */
export function RecordCard({
  title,
  amount,
  meta,
  children,
  muted,
  indented,
  className,
}: {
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
 * A figure the table would put under a column header, carrying that header with
 * it where only a screen reader hears it. "Valeur 285 000,00 €" rather than a
 * number in a run of numbers: the card can afford to show the name of every
 * column, but showing them would turn a glance into a form.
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
 * The sort the column headers carry, for a list that has no column headers.
 *
 * Same keys, same labels, same state as the table's headers: this only changes
 * where the reader presses. The direction is a button of its own rather than a
 * second press on the same control, because a dropdown that also toggles on
 * re-selection is a gesture nobody discovers.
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
      {/* Both 44px tall: this bar only exists on a screen driven by a thumb. */}
      <Select
        value={value}
        onChange={onChange}
        options={options}
        ariaLabel={t('sort.by')}
        buttonClassName="inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-sm text-ink"
      />
      <button
        type="button"
        onClick={onToggleDir}
        aria-label={dir === 'asc' ? t('sort.toDescending') : t('sort.toAscending')}
        title={dir === 'asc' ? t('sort.ascending') : t('sort.descending')}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-line-strong text-ink-soft hover:bg-surface-2 hover:text-ink"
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
