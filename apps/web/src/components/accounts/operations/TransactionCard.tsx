import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEur, signClass } from '../../../lib/format';
import { formatDate } from '../../../lib/preferences';
import { Money } from '../../../lib/privacy';
import { RecordCard, RecordFact } from '../../recordList';
import type { TxRow } from '../../../lib/movements';
import type { CategoryNode } from '../../../lib/categoryTree';
import {
  NoteEditor,
  TransactionButtons,
  TransactionCharges,
  type OperationActions,
} from './operationControls';
import { CategorySelect } from './CategorySelect';

/**
 * One operation, as a record rather than a table row.
 *
 * The label and the amount share the first line, and that is the whole repair: the
 * amount column of this table sat 250px past the right edge of a phone, so a reader
 * scrolling their operations could see what they spent money on and never how much.
 * The date and the account go underneath, and the category box gets the full width
 * of the record, which is the first time on a phone it has been wide enough to read
 * `Loisirs et sorties > Restaurants` without cutting it in half.
 */
export const TransactionCard = memo(function TransactionCard({
  tx,
  categories,
  actions,
  posInSet,
  setSize,
  measure,
}: {
  tx: TxRow;
  categories: CategoryNode[];
  actions: OperationActions;
  /** Its place in a windowed list, which a screen reader cannot count from the rows drawn. */
  posInSet?: number;
  setSize?: number;
  measure?: (id: string, el: HTMLElement | null) => void;
}) {
  const { t } = useTranslation('pages');
  return (
    <RecordCard
      ref={measure && ((el: HTMLLIElement | null) => measure(tx.id, el))}
      aria-posinset={posInSet}
      aria-setsize={setSize}
      title={<span className="text-sm font-medium">{tx.label}</span>}
      amount={
        <RecordFact
          label={t('transactions.form.amount')}
          className={`tnum text-sm font-medium ${signClass(Number(tx.amount))}`}
        >
          <Money>{formatEur(tx.amount)}</Money>
        </RecordFact>
      }
      meta={
        <span className="min-w-0 break-words">
          <RecordFact label={t('transactions.form.date')} className="tnum">
            {formatDate(tx.date)}
          </RecordFact>
          {' · '}
          <RecordFact label={t('transactions.form.account')}>{tx.accountName}</RecordFact>
        </span>
      }
    >
      <TransactionCharges tx={tx} />
      {actions.noting === tx.id ? (
        <NoteEditor tx={tx} onClose={actions.onNoteClose} onSaved={actions.onNoteSaved} />
      ) : (
        tx.note && <p className="mt-0.5 text-xs whitespace-pre-line text-ink-soft">{tx.note}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {/* Tall enough to be pressed with a thumb, and given the whole width of the
          record: it is the first time on a phone this box has been wide enough to read
          `Loisirs et sorties > Sorties culturelles` without cutting it in half. */}
        <CategorySelect
          tx={tx}
          categories={categories}
          onChange={(categoryId) => actions.onCategory(tx, categoryId)}
          saving={actions.savingCategory.has(tx.id)}
          disabled={actions.archived.has(tx.accountId)}
          className="min-h-9 min-w-0 flex-1 py-2"
        />
        {!actions.archived.has(tx.accountId) && (
          <TransactionButtons
            tx={tx}
            roomy
            onNote={() => actions.onNote(tx)}
            onEdit={() => actions.onEdit(tx)}
            onDelete={() => actions.onDelete(tx)}
          />
        )}
      </div>
    </RecordCard>
  );
});
