import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { invalidateValuation } from '../lib/invalidateValuation';
import { IconRefresh } from './icons';

/** What `POST /positions/:id/refresh` answers with. */
interface RefreshResult {
  price: number | null;
  priceDate: string | null;
  quoteCurrency: string | null;
  /** How long this security waits before it may be refreshed by hand again. */
  cooldownSeconds: number;
}

/**
 * The door the staleness warning was missing.
 *
 * Until now the only way out of a stale price was to resynchronise the whole account,
 * while the warning that the price was stale sat on the row: the reader had to guess
 * which of the two things to do. This is on the row, next to the warning.
 *
 * The wait after a refresh is shown and never silent. Inside it the button is disabled
 * and counts down in seconds, so a reader who wonders why nothing happens reads the
 * answer instead of clicking again. A click that gets through anyway, because the page
 * was reloaded and the browser forgot the wait, is refused by the server: the sentence
 * it answers with is shown here, and the seconds it carries restart the countdown.
 */
export function PriceRefreshButton({
  holdingId,
  roomy = false,
}: {
  holdingId: string;
  /** 44px of target, for the record list a thumb drives. The table keeps the small one. */
  roomy?: boolean;
}) {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const [until, setUntil] = useState<number | null>(null);
  const [left, setLeft] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // One tick a second while a wait is running, and nothing at all the rest of the time.
  useEffect(() => {
    if (until === null) return;
    const tick = () => {
      const seconds = Math.ceil((until - Date.now()) / 1000);
      setLeft(seconds > 0 ? seconds : 0);
      if (seconds <= 0) setUntil(null);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [until]);

  const refresh = useMutation({
    mutationFn: () => api.post<RefreshResult>(`/positions/${holdingId}/refresh`),
    onSuccess: (r) => {
      setFailed(false);
      setUntil(Date.now() + r.cooldownSeconds * 1000);
      // Only what the row cannot say for itself. A quote that came back normally needs
      // no sentence here: the cell next to this button is about to show the new figure
      // and drop its age mark, which is the whole answer. The two cases it cannot show
      // are a quote filed in a currency no total reads, and no quote at all.
      setMessage(
        r.quoteCurrency
          ? t('freshness.refreshedElsewhere', { currency: r.quoteCurrency })
          : r.priceDate
            ? null
            : t('freshness.refreshedNothing'),
      );
      // The API took a point of the curve on this quote before answering, so the header,
      // the chart and the variation pill are as out of date as the row. Only the row used
      // to be expired, which left the curve ending on the price just replaced.
      invalidateValuation(qc, holdingId);
    },
    onError: (e) => {
      setFailed(true);
      setMessage(e instanceof ApiError ? e.message : t('freshness.refreshFailed'));
      // A refusal for being too soon carries the seconds left, so the countdown picks
      // up where the reloaded page had lost it instead of the reader clicking to see.
      const left = e instanceof ApiError ? e.body.retryAfterSeconds : undefined;
      if (typeof left === 'number' && left > 0) setUntil(Date.now() + left * 1000);
    },
  });

  const waiting = until !== null && left > 0;
  const label = waiting
    ? t('freshness.refreshWait', { count: left })
    : refresh.isPending
      ? t('freshness.refreshing')
      : t('freshness.refresh');

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        // The row opens the detail panel; this button does its own thing on the row.
        onClick={(e) => {
          e.stopPropagation();
          setMessage(null);
          refresh.mutate();
        }}
        disabled={waiting || refresh.isPending}
        aria-label={label}
        title={label}
        // `roomy` says the caller drew a record list for a thumb and wants 44px at
        // every width, whatever the pointer: that list is only ever drawn in the card
        // shape, so 44px there is a size chosen, not a floor laid over another size.
        // Without it the button is 22px square, which is a table's density and a
        // pointer's target both, so the floor applies to a coarse pointer reading the
        // same table on a tablet or a phone. A mouse keeps the compact button it
        // always had, `p-1` and all, at every width.
        className={`inline-flex items-center justify-center gap-1 rounded-[var(--radius-sm)] text-ink-faint hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-ink-faint ${
          roomy ? 'min-h-11 min-w-11' : 'p-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11'
        }`}
      >
        <IconRefresh width={14} height={14} className={refresh.isPending ? 'animate-spin' : ''} />
        {/* The remaining wait, in the button itself: the reader sees why the click
            does nothing instead of finding out by clicking twice. */}
        {waiting && <span className="tnum text-[11px] max-md:text-xs">{left}&nbsp;s</span>}
      </button>
      {/* Only the cases the row itself cannot state, so this is rare and short-lived.
          Its width is fixed rather than left to the sentence: a cell that grows with
          its message pushes every figure of the table sideways while it is there. */}
      {message && (
        <span
          role="status"
          className={`ml-1.5 block w-36 text-left text-[11px] max-md:text-xs leading-snug ${
            failed ? 'text-negative' : 'text-ink-soft'
          }`}
        >
          {message}
        </span>
      )}
    </span>
  );
}
