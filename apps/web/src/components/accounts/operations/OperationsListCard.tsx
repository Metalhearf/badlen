import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { TransactionSort } from '@badlen/shared';
import { Button, Card } from '../../ui';
import { RecordList, SortMenu, type ColumnSort } from '../../recordList';
import { useNarrowerThan } from '../../../lib/useNarrowerThan';
import type { TxRow } from '../../../lib/movements';
import { useRestoredScroll } from '../../../lib/useRestoredScroll';
import { AutoCategorizeButton } from './AutoCategorizeButton';
import { OperationsTable, TABLE_MIN_WIDTH } from './OperationsTable';
import { TransactionCard } from './TransactionCard';
import type { OperationActions } from './operationControls';

/**
 * The figure beside the title, in the four sentences it can be.
 *
 * Two axes, and both matter. Whether a page is missing decides between one number and two,
 * which is the repair this count already carries. Whether the reader is filtering decides
 * what the number is *of*: "opérations chargées" and "résultats" are not the same claim,
 * and the second one is only honest because `total` is counted in the database with the
 * filters applied. A search showing "200 chargées" would be telling a reader the size of
 * their table when they asked the size of their answer.
 *
 * The singular is spelled rather than pluralised, because nothing else in this app declares
 * plural forms and one key that did would be the only one anybody had to remember.
 */
function countLabel(
  t: TFunction<'pages'>,
  { loaded, total, searching }: { loaded: number; total: number; searching: boolean },
): string {
  if (!searching) {
    return loaded < total
      ? t('transactions.countOf', { loaded, total })
      : t('transactions.loadedCount', { n: loaded });
  }
  if (loaded < total) return t('transactions.results.partial', { loaded, total });
  return total === 1 ? t('transactions.results.one') : t('transactions.results.many', { n: total });
}

/** The operations in hand, in whichever of its two shapes the card has room for. */
export function OperationsListCard({
  rows,
  total,
  searching,
  categories,
  actions,
  onCategorized,
  hasNextPage,
  loadingMore,
  loadMoreFailed,
  onLoadMore,
  sort,
  onSort,
}: {
  rows: TxRow[];
  /** How many operations answer the question, counted in the database. */
  total: number;
  searching: boolean;
  categories: { value: string; label: string }[];
  actions: OperationActions;
  onCategorized: () => void;
  hasNextPage: boolean;
  loadingMore: boolean;
  loadMoreFailed: boolean;
  onLoadMore: () => void;
  sort: ColumnSort<TransactionSort>;
  onSort: (next: (prev: ColumnSort<TransactionSort>) => ColumnSort<TransactionSort>) => void;
}) {
  const { t } = useTranslation('pages');
  // Which of the two shapes the list card has room for. Measured on the card and not
  // on the window: from `md` up the sidebar takes 248px of the window, so a 768px one
  // leaves this box narrower than a 700px one does.
  const { ref: listCardRef, narrow } = useNarrowerThan(TABLE_MIN_WIDTH);
  const scroll = useRestoredScroll();

  return (
    <Card className="animate-rise overflow-hidden !p-0" ref={listCardRef}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        {/* The count beside the title it counts, so a phone spends one line on both and the
          button wraps alone under them. */}
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="font-display text-lg tracking-tight">{t('transactions.operations')}</h2>
          {/* A bare number beside a title reads as the size of the thing the title names,
            where it is the size of the slice: a reader holding 5304 operations is shown
            "200" with nothing on screen telling them the two differ. Two numbers while
            a page is missing, one when the list is whole, and never one number standing
            for both.

            Under a search it counts the matches and says so: `total` comes from the
            database with the filters applied, so it is how many operations answer the
            question, not how many of them have been read. */}
          <span className="text-xs text-ink-faint">
            {countLabel(t, { loaded: rows.length, total, searching })}
          </span>
        </div>
        <AutoCategorizeButton onCategorized={onCategorized} />
      </div>
      {narrow && (
        // The table's two sortable headers, for a list that has no header row; outside the
        // scrolling window so it stays in reach.
        <SortMenu
          className="border-b border-line px-5 py-2.5"
          options={[
            { value: 'date' as const, label: t('transactions.form.date') },
            { value: 'amount' as const, label: t('transactions.form.amount') },
          ]}
          value={sort.key}
          dir={sort.dir}
          onChange={(key) => onSort(() => ({ key, dir: 'desc' }))}
          onToggleDir={() =>
            onSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
          }
        />
      )}
      {narrow ? (
        /* The same window as the table below, and only the axis changes: `overflow-y`
          rather than `overflow`, since a record has nothing to scroll sideways. No
          window at all is wrong on a phone: 200 records is 30 000px of page, and it
          puts "load more", the one control that answers the count in the header,
          three quarters of an hour of thumb away. */
        <div className="max-h-[32rem] overflow-y-auto" {...scroll}>
          <RecordList label={t('transactions.operations')}>
            {rows.map((tx) => (
              <TransactionCard key={tx.id} tx={tx} categories={categories} actions={actions} />
            ))}
          </RecordList>
        </div>
      ) : (
        <OperationsTable
          rows={rows}
          categories={categories}
          actions={actions}
          sort={sort}
          onSort={onSort}
        />
      )}
      {/* Outside the scrolling area, so it stays in view: the reader who reached the
        last row is exactly the reader who needs to know the list did not end there and
        what to do about it. The count above says how many are missing; this is where
        they get asked for. */}
      {hasNextPage && (
        <div className="border-t border-line px-5 py-3">
          <Button variant="outline" onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore
              ? t('transactions.loadingMore')
              : t('transactions.loadMore', { n: total - rows.length })}
          </Button>
          {loadMoreFailed && (
            <p role="alert" className="mt-2 text-xs text-negative">
              {t('transactions.loadMoreError')}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
