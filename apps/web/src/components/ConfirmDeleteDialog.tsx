import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './ui';
import { useDialogFocus } from '../lib/useDialogFocus';

/**
 * Confirmation before a deletion that cannot be undone.
 *
 * Its own component because two screens now delete the same operation: the operations
 * list, and the movements of a compte on /patrimoine. A second dialog written beside this
 * one would be a second answer to "is this really gone", and the two would say different
 * things the first time one of them was reworded.
 *
 * What differs between callers is the question and the name of the thing, so both are
 * passed in; the wording about what deletion means stays with the caller that knows, which
 * is why the body is a suffix after the name rather than a sentence built here.
 *
 * `facts` is for the caller whose name does not identify a row on its own. Sixty months of
 * a compte hold four operations called "Virement", and the reader who clicked one bin too
 * far down the list reads the same name here as on the row they meant: this is the last
 * screen before the row is gone, so what tells two rows apart -- the date it happened, the
 * amount it moved -- belongs on it.
 */
export function ConfirmDeleteDialog({
  title,
  name,
  facts,
  bodySuffix,
  confirmLabel,
  pendingLabel,
  error,
  pending,
  onCancel,
  onConfirm,
}: {
  title: string;
  /** The row being deleted, named, so the reader confirms a thing and not a gesture. */
  name: string;
  /** What tells this row from the one above it, where the name alone does not. */
  facts?: ReactNode;
  bodySuffix: string;
  confirmLabel: string;
  pendingLabel: string;
  error: string | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation('pages');
  // Generated rather than fixed: two of these can be mounted by two screens at once, and
  // a duplicated id would have both dialogs labelled by whichever heading rendered first.
  const titleId = useId();
  const panel = useDialogFocus<HTMLDivElement>(onCancel);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onCancel}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="font-display text-lg tracking-tight">
          {title}
        </h2>
        <p className="mt-2 text-sm text-ink-soft">
          <b className="text-ink">{name}</b> {bodySuffix}
        </p>
        {/* Under the sentence rather than inside it: the reader checking they clicked the
            right row scans two figures, and figures buried in prose are read as prose. */}
        {facts && <p className="mt-1.5 text-sm text-ink-soft">{facts}</p>}
        {error && (
          <p role="alert" className="mt-3 text-sm text-negative">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {t('transactions.form.cancel')}
          </Button>
          <button
            onClick={onConfirm}
            disabled={pending}
            className="inline-flex items-center justify-center rounded-[var(--radius-sm)] bg-negative px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 disabled:opacity-50"
          >
            {pending ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
