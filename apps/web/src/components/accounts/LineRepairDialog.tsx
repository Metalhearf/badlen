import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { DialogShell } from '../ui';
import { AssetMark } from '../AssetMark';
import { HoldingRepairForm, type HoldingRepairProps } from '../HoldingRepairForm';
import { IconClose } from '../icons';

/**
 * Repairing what was declared about one line, opened from the row that declares it.
 *
 * **On the row and not inside the panel**, because every gesture here is a repair of a
 * statement rather than an event of the money: none of them is a movement of a month, and
 * none is what a reader opens a line to *look* at. The quantity being corrected is printed
 * under the name of the security and the amount invested is what that row's Plus-value
 * column divides by, so the gesture is one reach from the figure that is wrong.
 *
 * **The pencil**, because that is what every other list of the product draws for a
 * correction (`RowIconButton`), beside the name rather than in a column of its own, for
 * the reason written out in `AssetsTable`. The name keeps its own door onto what the line
 * is worth, two doors on one row because they answer two questions.
 *
 * **A dialog, and the security named in it.** The fields do not fit on a row at 390px, and
 * the form carries no name of its own: the frame is what says which line is being
 * repaired. Deleting the line is inside, behind its confirmation.
 */
export function LineRepairDialog({
  name,
  kind,
  ticker,
  contract,
  onClose,
  ...form
}: HoldingRepairProps & {
  /** The security, as the reader knows it: what is being repaired. */
  name: string;
  kind: string;
  ticker: string | null;
  contract?: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const titleId = useId();

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <DialogShell onClose={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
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
            <div className="mt-2 flex min-w-0 items-center gap-2.5">
              <AssetMark kind={kind} ticker={ticker} contract={contract} name={name} />
              <p className="min-w-0 break-words text-sm text-ink-soft">{name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common:close')}
            className="-mr-1 inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>

        <HoldingRepairForm {...form} />
      </div>
    </DialogShell>
  );
}
