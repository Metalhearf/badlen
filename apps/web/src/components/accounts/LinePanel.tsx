import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { useDialogFocus } from '../../lib/useDialogFocus';
import type { PositionDetail } from '../../lib/positions';
import { HoldingRepairForm, type HoldingRepairProps } from '../HoldingRepairForm';
import { LotsEditor } from '../LotsEditor';
import { LoadError } from '../LoadError';
import { IconClose } from '../icons';

/**
 * One held line, opened from the tab that lists it: everything a reader does to that line.
 *
 * **Why here.** The Détails tab is where a reader meets a line, and a dated order is an
 * event of that line, so the thread of orders belongs beside it and not on another page.
 * Beside means this panel and not a second control on the row: the row already has one
 * door, opened by the name of the security, and the four gestures behind it -- correcting
 * the figures typed by hand, dating the entry into the portfolio, declaring the line worth
 * nothing, deleting it -- are gestures on the same object as adding, correcting and
 * deleting an order. A second door onto one line is the duplication the previous pass
 * removed from /positions, and it would come straight back as a lot icon in the row.
 *
 * **What that placement buys.** The link a lot has with the quantity is on screen in one
 * glance. Above, the quantity, the amount invested and the fees are either three fields or
 * three read-only figures, and which of the two they are is decided by whether this line
 * carries a single lot. Below, the lots that decide it. The sentence explaining the first
 * -- "deduced from the dated lots of this line, correct the lot itself in the thread
 * below" -- named nothing on screen for as long as the thread lived on another page.
 *
 * **Width.** The lot table asks for 44rem before it starts scrolling sideways, which is
 * why this dialog is wider than the form alone needed: at `max-w-lg` it would have opened
 * on a table scrolled off its own right edge. It scrolls inside itself, because the two
 * sections plus what each of them explains are taller than a phone.
 */
export function LinePanel({
  name,
  onClose,
  ...form
}: HoldingRepairProps & {
  /** The security, as the reader knows it: what the panel is about. */
  name: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const titleId = useId();

  // The lots of this line, from the route that has always answered them. The list this
  // panel was opened from does not carry them: it says how many units are held and where
  // that figure comes from, which is the summary of what is below.
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: ['position', form.holdingId],
    queryFn: () => api.get<PositionDetail>(`/positions/${form.holdingId}`),
  });

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          {/* The security names the panel now, and the two things done to it are headings
              under it: the panel is about a line, not about one of the forms it holds. */}
          <h2 id={titleId} className="min-w-0 break-words font-display text-lg tracking-tight">
            {name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancel')}
            className="-mr-1 inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] p-1 text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <IconClose width={18} height={18} />
          </button>
        </div>

        <h3 className="mb-3 font-display text-base tracking-tight">
          {t('positions.repair.title')}
        </h3>
        <HoldingRepairForm {...form} />

        {/* The thread of orders, which draws its own rule above itself. Absent while the
            answer is on the wire rather than drawn empty: an empty state saying this line
            has no lot, on a line that has twelve, is a sentence the reader would act on. */}
        {isError && !data ? (
          <section className="mt-6 border-t border-line pt-5">
            <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
          </section>
        ) : isLoading || !data ? (
          <p className="mt-6 border-t border-line pt-5 text-sm text-ink-faint">{t('loading')}</p>
        ) : (
          <LotsEditor
            holdingId={form.holdingId}
            lots={data.lots}
            // The switch, said at the moment it is about to happen and not after. A reader
            // typing their first lot has to know it before they save it: the quantity they
            // typed stops being read, the lots answer instead, and the figure they see in
            // every total changes. Only while there is no lot: once the lots decide, the
            // three read-only figures in the form above say so already.
            notice={
              form.fromLots ? null : (
                <p className="mb-3 rounded-[var(--radius-sm)] border border-line bg-surface-2 px-3 py-2 text-xs text-ink-soft">
                  {t('positions.lotEdit.firstLotSwitch', { quantity: form.heldQuantity })}
                </p>
              )
            }
          />
        )}
      </div>
    </div>
  );
}
