import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useDialogFocus } from '../../lib/useDialogFocus';
import type { PositionDetail } from '../../lib/positions';
import { DialogShell } from '../ui';
import { LoadError } from '../LoadError';
import { AssetMark } from '../AssetMark';
import { IconClose } from '../icons';
import { LineComposition } from './LineComposition';
import { LineValueOverTime } from './LineValueOverTime';

/**
 * One held line, opened from the tab that lists it: what it has been worth, and what it is
 * made of.
 *
 * **Two things, and nothing to type.** This is a reading of a line and only that, in the
 * order a reader asks the two questions: what has this done, then what is it. Both are
 * answers no other screen of the product gives, a line has no per-line curve anywhere
 * else, and the Analyse tab weights the same sectors across a whole account.
 *
 * The gestures live where they belong instead: a dated order is a movement of the account
 * and is recorded and corrected on the Mouvements tab (`AddLotDialog`, `lotEditing`), and
 * repairing what was declared about the line is behind the pencil on the row that declares
 * it (`LineRepairDialog`).
 *
 * **Width.** `max-w-4xl` for the composition alone: a donut beside two columns of names is
 * what asks for the room, and the curve fills whatever it is given.
 */
/**
 * The line whose panel is open, held in the address as `?ligne=<id>`: Back closes the panel
 * instead of leaving the screen, and a reload or a shared link opens it again.
 *
 * Closing walks back over the entry that opening pushed, so Back and the cross leave the
 * same history. A panel reached by a link has no such entry behind it, and closing it only
 * drops the parameter.
 */
export function useOpenedLine() {
  const [params, setParams] = useSearchParams();
  const pushed = (useLocation().state as { linePushed?: boolean } | null)?.linePushed;
  const navigate = useNavigate();
  const open = (id: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('ligne', id);
        return next;
      },
      { state: { linePushed: true } },
    );
  const close = () => {
    if (pushed) return void navigate(-1);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('ligne');
        return next;
      },
      { replace: true },
    );
  };
  return [params.get('ligne'), open, close] as const;
}

export function LinePanel({
  name,
  kind,
  ticker,
  contract,
  holdingId,
  onClose,
}: {
  /** The security, as the reader knows it: what the panel is about. */
  name: string;
  kind: string;
  ticker: string | null;
  contract?: string | null;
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
    <DialogShell onClose={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          {/* The security names the panel, and the two readings under it are headings: the
              panel is about a line, not about one of the two charts it holds. */}
          <div className="flex min-w-0 items-center gap-3">
            <AssetMark kind={kind} ticker={ticker} contract={contract} name={name} />
            <h2 id={titleId} className="min-w-0 break-words font-display text-lg tracking-tight">
              {name}
            </h2>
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
    </DialogShell>
  );
}
