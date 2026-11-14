import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { TRANSACTION_NOTE_MAX_LENGTH } from '@badlen/shared';
import { ApiError, api } from '../../../lib/api';
import { formatEur } from '../../../lib/format';
import { IconEdit, IconNote, IconTrash } from '../../icons';
import type { TxRow } from '../../../lib/movements';
import { composing } from '../../../lib/ime';

/** What a row of this ledger lets the reader do, passed down whole rather than one at a time. */
export interface OperationActions {
  onCategory: (tx: TxRow, categoryId: string | null) => void;
  onNote: (tx: TxRow) => void;
  onNoteClose: () => void;
  onNoteSaved: () => void;
  onEdit: (tx: TxRow) => void;
  onDelete: (tx: TxRow) => void;
  /** The operations whose category change is still on the wire. */
  savingCategory: ReadonlyMap<string, unknown>;
  /** The row whose note is open for writing, or null when none is. One at a time. */
  noting: string | null;
  /** The accounts archived, whose operations take no change at all. */
  archived: ReadonlySet<string>;
}

/** What the operation cost on top of its amount, when it cost anything. */
export function TransactionCharges({ tx }: { tx: TxRow }) {
  const { t } = useTranslation('pages');
  const fee = Number(tx.fee ?? 0) !== 0;
  const tax = Number(tx.tax ?? 0) !== 0;
  if (!fee && !tax) return null;
  return (
    <div className="mt-0.5 text-xs text-ink-faint">
      {fee && <span>{t('transactions.fee', { amount: formatEur(tx.fee!) })}</span>}
      {fee && tax && <span> · </span>}
      {tax && <span>{t('transactions.tax', { amount: formatEur(tx.tax!) })}</span>}
    </div>
  );
}

/**
 * The three gestures an operation accepts, wherever it is drawn.
 *
 * Each named after the operation, for the same reason as the combo box above: two
 * identical "Edit" buttons per row, repeated 189 times, name nothing a screen reader
 * can tell apart.
 */
export function TransactionButtons({
  tx,
  onNote,
  onEdit,
  onDelete,
  roomy = false,
}: {
  tx: TxRow;
  onNote: () => void;
  onEdit: () => void;
  onDelete: () => void;
  /** Thumb-sized targets, for the record list. */
  roomy?: boolean;
}) {
  const { t } = useTranslation('pages');
  // 36 by 36 in the record list, for the same reason as the account actions: that is
  // the floor this project gives anything a thumb has to hit.
  //
  // The compact spelling is the table's, and it owed the same floor: `p-2` around a 16px
  // glyph is 32 square, which the sweep found six hundred times on this one page. Asked
  // for by the pointer and not by the layout, so the table keeps its dense rows under a
  // mouse and grows them only where a thumb is doing the pointing. Same two utilities as
  // `RowIconButton`, which is the shape this app gives a row action.
  const pad = roomy
    ? 'flex h-9 w-9 items-center justify-center'
    : 'p-2 pointer-coarse:min-h-9 pointer-coarse:min-w-9 inline-flex items-center justify-center';
  return (
    <div className={roomy ? 'flex flex-wrap gap-0.5' : 'flex justify-end gap-0.5'}>
      {/* The way in, for a row that has no note to click on yet. It sits in the group
        of buttons the row already had rather than in a column of its own, so nothing
        widens and no row grows a box it will never be given anything to hold. The
        label says which of the two gestures it is, because "write" and "correct" are
        not the same thing to someone hearing the row read out. */}
      <button
        aria-label={t(tx.note ? 'transactions.noteEditOf' : 'transactions.noteAddOf', {
          label: tx.label,
        })}
        title={t(tx.note ? 'transactions.noteEdit' : 'transactions.noteAdd')}
        onClick={onNote}
        className={`rounded ${pad} transition-colors hover:bg-surface-2 hover:text-ink ${
          tx.note ? 'text-ink' : 'text-ink-soft'
        }`}
      >
        <IconNote width={16} height={16} />
      </button>
      <button
        aria-label={t('transactions.editOf', { label: tx.label })}
        title={t('transactions.edit')}
        onClick={onEdit}
        className={`rounded ${pad} text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink`}
      >
        <IconEdit width={16} height={16} />
      </button>
      <button
        aria-label={t('transactions.deleteOf', { label: tx.label })}
        title={t('transactions.delete')}
        onClick={onDelete}
        className={`rounded ${pad} text-ink-soft transition-colors hover:bg-surface-2 hover:text-negative`}
      >
        <IconTrash width={16} height={16} />
      </button>
    </div>
  );
}

/**
 * Writing the note of one operation, in the row itself.
 *
 * In place rather than in a dialog because this is the lightest gesture the page has: a
 * reader remembers who the dinner was with and writes it down. It opens where the note will
 * be read, it saves on Enter, and it closes on Escape without writing anything.
 *
 * Emptying the box deletes the note. That is the only way to delete one, and it is why the
 * save is offered on an unchanged-looking empty box too: clearing the text is an edit.
 */
export function NoteEditor({
  tx,
  onClose,
  onSaved,
}: {
  tx: TxRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('pages');
  const [text, setText] = useState(tx.note ?? '');
  const save = useMutation({
    // Sent as typed; the API trims it and stores blank text as no note at all, so the
    // browser never has to decide which of "" and null means empty.
    mutationFn: () => api.patch(`/transactions/${tx.id}`, { note: text }),
    onSuccess: onSaved,
  });

  return (
    // Stacked, not side by side: the label cell of a table row is as narrow as the table
    // makes it, and buttons placed beside the box spilled over the category next to them.
    <div className="mt-1 flex flex-col items-start gap-1">
      <textarea
        // Named after the operation, like every other control in these rows: without it a
        // screen reader meets an unlabelled text box.
        aria-label={t('transactions.noteOf', { label: tx.label })}
        autoFocus
        rows={2}
        maxLength={TRANSACTION_NOTE_MAX_LENGTH}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (composing(e.nativeEvent)) return;
          if (e.key === 'Escape') onClose();
          // Enter saves, Shift+Enter breaks the line: a note is usually one sentence, and
          // the reader who wants a second one still has a way to say so.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            save.mutate();
          }
        }}
        placeholder={t('transactions.notePlaceholder')}
        className="w-full min-w-0 rounded-[var(--radius-sm)] border border-line bg-surface px-2 py-1 text-xs text-ink"
      />
      <div className="flex gap-1">
        <button
          onClick={() => !save.isPending && save.mutate()}
          aria-disabled={save.isPending || undefined}
          className="rounded-[var(--radius-sm)] bg-ink px-2 py-1 text-xs text-paper aria-disabled:opacity-50"
        >
          {save.isPending ? t('transactions.form.saving') : t('transactions.form.save')}
        </button>
        <button
          onClick={onClose}
          className="rounded-[var(--radius-sm)] px-2 py-1 text-xs text-ink-soft hover:bg-surface-2"
        >
          {t('transactions.form.cancel')}
        </button>
      </div>
      {save.isError && (
        <p role="alert" className="text-xs text-negative">
          {/* As everywhere else a write can fail: the server's sentence when there is one,
              and the shared connection sentence when there is not. */}
          {save.error instanceof ApiError ? save.error.message : t('common:actionError')}
        </p>
      )}
    </div>
  );
}
