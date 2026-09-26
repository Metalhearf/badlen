import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useDialogFocus } from '../../lib/useDialogFocus';
import type { PositionDetail } from '../../lib/positions';
import { LoadError } from '../LoadError';
import { IconClose } from '../icons';
import { LineComposition } from './LineComposition';
import { LineValueOverTime } from './LineValueOverTime';

/**
 * One held line, opened from the tab that lists it: what it has been worth, and what it is
 * made of.
 *
 * **Two things, and nothing to type.** This is a reading of a line and only that. The curve
 * comes first and the composition under it, which is the order a reader asks the two
 * questions in: what has this done, then what is it. Both are answers no other screen of
 * the product gives -- a line has no per-line curve anywhere else, and the Analyse tab
 * weights the same sectors across a whole account instead of showing one line's own.
 *
 * **What left, and where it went.** The thread of dated orders, the form that added one and
 * the form that repaired the line all stood here until the three of them found homes of
 * their own. An order is a movement of the account, so it is read, recorded, corrected and
 * deleted on the Mouvements tab, month by month, beside the cash flows of the same weeks
 * (`AddLotDialog`, `lotEditing`). Repairing what was declared about the line is a gesture on
 * the row that declares it, behind the pencil `AssetsTable` draws there
 * (`LineRepairDialog`). Neither of them was a reading of the line, and stacked under one it
 * made the panel a place a reader passed a deletion on the way to a chart.
 *
 * **Width.** `max-w-4xl` for the composition alone: a donut beside two columns of names is
 * what asks for the room, and the curve fills whatever it is given. It still scrolls inside
 * itself, because a chart plus a ring plus two lists is taller than a phone.
 */
export function LinePanel({
  name,
  holdingId,
  onClose,
}: {
  /** The security, as the reader knows it: what the panel is about. */
  name: string;
  holdingId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('wealth');
  const titleId = useId();

  // The rebuilt curve of this line and the orders marked on it. The list this panel was
  // opened from carries neither: it says what the line is worth today and how many units
  // are held, which is one point of the curve drawn here.
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.position(holdingId),
    queryFn: () => api.get<PositionDetail>(`/positions/${holdingId}`),
  });

  const panel = useDialogFocus<HTMLDivElement>(onClose);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          {/* The security names the panel, and the two readings under it are headings: the
              panel is about a line, not about one of the two charts it holds. */}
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

        {/* The curve is the one of the two readings that needs this answer, so a refusal
            takes its place rather than the whole panel's: the composition asks a route of
            its own and has no reason to disappear with it. */}
        {isError && !data ? (
          <div className="mb-6">
            <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
          </div>
        ) : (
          <LineValueOverTime name={name} detail={data ?? null} loading={isLoading} />
        )}
        <LineComposition holdingId={holdingId} />
      </div>
    </div>
  );
}
