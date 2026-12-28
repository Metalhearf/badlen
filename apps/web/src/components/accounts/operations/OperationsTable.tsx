import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TransactionSort } from '@badlen/shared';
import { formatEur, signClass } from '../../../lib/format';
import { formatDate } from '../../../lib/preferences';
import { Money } from '../../../lib/privacy';
import type { TxRow } from '../../../lib/movements';
import type { CategoryNode } from '../../../lib/categoryTree';
import { useRestoredScroll } from '../../../lib/useRestoredScroll';
import { useWindowedRows } from '../../../lib/useWindowedRows';
import { ColumnHead, type ColumnSort } from '../../recordList';
import {
  NoteEditor,
  TransactionButtons,
  TransactionCharges,
  type OperationActions,
} from './operationControls';
import { CategorySelect } from './CategorySelect';

/** What the table needs to hold its five columns. Under it, it stops being a table. */
export const TABLE_MIN_WIDTH = 44 * 16;

/**
 * The ledger as five columns: the date, what it was, its category, its amount, its
 * gestures. The category takes a share of the width and the label the rest, so on a wide
 * screen the columns spread over the row instead of the right three hugging the edge.
 */
export const OperationsTable = memo(function OperationsTable({
  rows,
  categories,
  actions,
  sort,
  onSort,
}: {
  rows: TxRow[];
  categories: CategoryNode[];
  actions: OperationActions;
  sort: ColumnSort<TransactionSort>;
  onSort: (next: (prev: ColumnSort<TransactionSort>) => ColumnSort<TransactionSort>) => void;
}) {
  const { t } = useTranslation('pages');
  const scroll = useRestoredScroll();
  const win = useWindowedRows(
    rows.map((r) => r.id),
    actions.noting,
    scroll,
  );
  return (
    <div
      className="max-h-[32rem] overflow-auto"
      ref={win.ref}
      onScroll={win.onScroll}
      onFocus={win.onFocus}
    >
      {/* A windowed table says its size, or a screen reader counts only the rows drawn. */}
      <table
        className="w-full min-w-[44rem] text-sm"
        aria-rowcount={win.windowed ? rows.length + 1 : undefined}
      >
        <caption className="sr-only">{t('transactions.operations')}</caption>
        {/* Sticky, so the sort stays in reach down the list; the rule under it is a
            shadow because a collapsed border scrolls away with the first row. */}
        <thead className="sticky top-0 z-[1] bg-surface shadow-[inset_0_-1px_0_var(--line)]">
          <tr
            className="text-xs uppercase tracking-wider text-ink-faint"
            aria-rowindex={win.windowed ? 1 : undefined}
          >
            <ColumnHead
              label={t('transactions.form.date')}
              col="date"
              sort={sort}
              onSort={onSort}
              className="w-36 pl-5 text-left"
            />
            <th scope="col" className="py-2.5 pl-3 text-left font-medium">
              {t('transactions.form.label')}
            </th>
            <th scope="col" className="w-[24%] py-2.5 pl-6 text-left font-medium">
              {t('transactions.form.category')}
            </th>
            <ColumnHead
              label={t('transactions.form.amount')}
              col="amount"
              sort={sort}
              onSort={onSort}
              className="w-36 pl-3 text-right"
            />
            <th scope="col" className="w-32 py-2.5 pr-5 pl-3">
              <span className="sr-only">{t('transactions.colActions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {win.slots.map((slot) =>
            typeof slot === 'number' ? (
              <OperationRow
                key={rows[slot]!.id}
                tx={rows[slot]!}
                rowIndex={win.windowed ? slot + 2 : undefined}
                categories={categories}
                actions={actions}
                measure={win.measure}
              />
            ) : (
              <tr key={`gap-${slot.from}`} aria-hidden style={{ height: slot.gap }}>
                <td colSpan={5} className="p-0" />
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
});

/** One row, drawn again only when its operation, the categories or the actions change. */
const OperationRow = memo(function OperationRow({
  tx,
  rowIndex,
  categories,
  actions,
  measure,
}: {
  tx: TxRow;
  rowIndex?: number;
  categories: CategoryNode[];
  actions: OperationActions;
  measure?: (id: string, el: HTMLElement | null) => void;
}) {
  return (
    <tr
      ref={measure && ((el) => measure(tx.id, el))}
      aria-rowindex={rowIndex}
      className="border-b border-line last:border-0 hover:bg-surface-2"
    >
      {/* One line whatever the date format spells, and `pl-3` on the label
        beside it, or two hundred rows read `2026-09-26Cinéma`. */}
      <td className="py-3 pl-5 tnum whitespace-nowrap text-ink-faint">{formatDate(tx.date)}</td>
      <td className="py-3 pl-3">
        <span className="block text-ink">{tx.label}</span>
        <span className="block text-xs text-ink-faint">{tx.accountName}</span>
        <TransactionCharges tx={tx} />
        {/* An occasional annotation, so it takes room only when there is one
          to show: no empty box, no placeholder line, nothing added to the
          5303 rows that carry no note. Under the label because that is where
          the row already says the things the amount does not. */}
        {actions.noting === tx.id ? (
          <NoteEditor tx={tx} onClose={actions.onNoteClose} onSaved={actions.onNoteSaved} />
        ) : (
          tx.note && <p className="mt-0.5 text-xs whitespace-pre-line text-ink-soft">{tx.note}</p>
        )}
      </td>
      <td className="py-3 pl-6">
        {/* Capped, and that cap is what makes `min-w-[44rem]` above true: the box is as
          wide as its category, and `title` carries what the cap cuts. */}
        <CategorySelect
          tx={tx}
          categories={categories}
          onChange={(categoryId) => actions.onCategory(tx, categoryId)}
          saving={actions.savingCategory.has(tx.id)}
          disabled={actions.archived.has(tx.accountId)}
          className="max-w-[13rem]"
        />
      </td>
      <td
        className={`py-3 pl-3 text-right tnum font-medium whitespace-nowrap ${signClass(Number(tx.amount))}`}
      >
        <Money>{formatEur(tx.amount)}</Money>
      </td>
      <td className="py-3 pr-5 pl-3 text-right">
        {!actions.archived.has(tx.accountId) && (
          <TransactionButtons
            tx={tx}
            onNote={() => actions.onNote(tx)}
            onEdit={() => actions.onEdit(tx)}
            onDelete={() => actions.onDelete(tx)}
          />
        )}
      </td>
    </tr>
  );
});
