import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { HoldingRepairForm, type HoldingRepairProps } from '../HoldingRepairForm';
import { IconClose } from '../icons';

/**
 * Repairing what was declared about one line, opened from the row that declares it.
 *
 * **Why on the row and not inside the panel.** Seven gestures live here and every one of
 * them is a repair of a statement rather than an event of the money: a quantity typed with
 * one zero too many, an amount invested, the brokerage paid, the fund's TER, the day the
 * line entered the portfolio, the declaration that it is worth nothing, and the deletion of
 * the line. None of them is a movement of a month, which is why the Transactions tab is
 * not their home; and none of them is what a reader opens a line to *look* at, which is why
 * they are no longer at the bottom of the panel the name of the line opens. What they are
 * about is the row: the quantity being corrected is printed under the name of the security,
 * the amount invested is what the Plus-value column of that same row divides by. The
 * gesture is one reach from the figure that is wrong.
 *
 * **The pencil, because that is what this app draws.** Every other list of the product
 * puts a correction on its row behind the same glyph -- the movements of a compte, the
 * balance history, the categories -- through `RowIconButton`, and a reader who has learnt
 * it once meets it again here. It sits beside the name rather than in a column of its own,
 * for a reason measured in a browser and written out in `AssetsTable`. The name keeps its
 * own door, which now opens what the line is worth and what it holds: two doors on one row
 * because they answer two questions, and each is named for a reader who hears them.
 *
 * **A dialog, and the security named in it.** The seven fields do not fit on a row at
 * 390px, and the form itself carries no name of its own on purpose: it is the frame that
 * says which line is being repaired, or a reader corrects a quantity with nothing on screen
 * saying whose. Deleting the line is inside, behind its confirmation, and closing on
 * `onDone` is what takes the row away with it.
 */
export function LineRepairDialog({
  name,
  onClose,
  ...form
}: HoldingRepairProps & {
  /** The security, as the reader knows it: what is being repaired. */
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const titleId = useId();

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg tracking-tight">
              {t('positions.repair.title')}
            </h2>
            {/* Under the heading rather than in it: the heading says what the dialog does,
                and the security says what it is being done to. Two lines, so the name of a
                fund that runs to sixty characters does not push the gesture out of sight. */}
            <p className="mt-1 min-w-0 break-words text-sm text-ink-soft">{name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancel')}
            className="-mr-1 inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>

        <HoldingRepairForm {...form} />
      </div>
    </div>
  );
}
