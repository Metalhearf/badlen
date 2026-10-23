import { useTranslation } from 'react-i18next';
import { formatEur, signClass } from '../../../lib/format';
import { formatDate } from '../../../lib/preferences';
import { Money } from '../../../lib/privacy';
import type { TxRow } from '../../../lib/movements';
import { useRestoredScroll } from '../../../lib/useRestoredScroll';
import {
  CategorySelect,
  NoteEditor,
  TransactionButtons,
  TransactionCharges,
  type OperationActions,
} from './operationControls';

/** What the table needs to hold its five columns. Under it, it stops being a table. */
export const TABLE_MIN_WIDTH = 40 * 16;

/** The ledger as five columns: the date, what it was, its category, its amount, its gestures. */
export function OperationsTable({
  rows,
  categories,
  actions,
}: {
  rows: TxRow[];
  categories: { value: string; label: string }[];
  actions: OperationActions;
}) {
  const { t } = useTranslation('pages');
  const scroll = useRestoredScroll();
  return (
    <div className="max-h-[32rem] overflow-auto" {...scroll}>
      <table className="w-full min-w-[40rem] text-sm">
        <caption className="sr-only">{t('transactions.operations')}</caption>
        {/* A header row nobody sees, and every reader hears. This ledger draws no
            column titles on purpose: the filter bar above already says what the
            five columns are, and a row is read at a glance by its shape. A screen
            reader has no shape to read, and announced the five cells of a row as
            five unrelated values, so the words the form uses for those same five
            things are here, out of sight. `sr-only` takes the row out of the
            flow, which is why the table keeps the exact geometry it had: measured
            at 982 x 10599 with 53px rows before and after. */}
        <thead className="sr-only">
          <tr>
            <th scope="col">{t('transactions.form.date')}</th>
            <th scope="col">{t('transactions.form.label')}</th>
            <th scope="col">{t('transactions.form.category')}</th>
            <th scope="col">{t('transactions.form.amount')}</th>
            <th scope="col">{t('transactions.colActions')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((tx) => (
            <tr key={tx.id} className="border-b border-line last:border-0 hover:bg-surface-2">
              {/* One line, whatever the reader's date format spells. This list draws
                inside a panel rather than against the whole window, and the room
                that leaves at 1280px is where a wrapped date puts `2026-08-26` on
                two lines. `min-w-[40rem]` above is what the card scrolls to when
                there is genuinely no room.

                And `pl-3` on the cell beside it, the gutter every other column of
                this table already has: without it the date ends exactly where the
                label begins, 0 px between the two boxes at 1280, and two hundred
                rows read `2026-09-26Cinéma`. */}
              <td className="py-2.5 pl-5 tnum whitespace-nowrap text-ink-faint">
                {formatDate(tx.date)}
              </td>
              <td className="py-2.5 pl-3">
                {tx.label}
                <span className="ml-2 text-xs text-ink-faint">{tx.accountName}</span>
                <TransactionCharges tx={tx} />
                {/* An occasional annotation, so it takes room only when there is one
                  to show: no empty box, no placeholder line, nothing added to the
                  5303 rows that carry no note. Under the label because that is where
                  the row already says the things the amount does not. */}
                {actions.noting === tx.id ? (
                  <NoteEditor tx={tx} onClose={actions.onNoteClose} onSaved={actions.onNoteSaved} />
                ) : (
                  tx.note && (
                    <p className="mt-0.5 text-xs whitespace-pre-line text-ink-soft">{tx.note}</p>
                  )
                )}
              </td>
              <td className="py-2.5">
                {/* Capped, and that cap is what makes `min-w-[40rem]` above true.
                  A `<select>` is as wide as its longest option, and the eighty-seven
                  entries of the category tree made this one 407px: the table's real
                  minimum was 825px, so at 1024 it scrolled sideways inside its card
                  exactly the way a phone does, with the amount 119px out of sight.
                  The box shows the current category and `title` carries the rest. */}
                <CategorySelect
                  tx={tx}
                  options={categories}
                  onChange={(categoryId) => actions.onCategory(tx, categoryId)}
                  saving={actions.savingCategory.has(tx.id)}
                  className="max-w-[13rem] truncate"
                />
              </td>
              <td className={`py-2.5 text-right tnum ${signClass(Number(tx.amount))}`}>
                <Money>{formatEur(tx.amount)}</Money>
              </td>
              <td className="py-2.5 pr-5 pl-3 text-right">
                <TransactionButtons
                  tx={tx}
                  onNote={() => actions.onNote(tx)}
                  onEdit={() => actions.onEdit(tx)}
                  onDelete={() => actions.onDelete(tx)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
