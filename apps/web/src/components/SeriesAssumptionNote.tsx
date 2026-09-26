import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { formatDate } from '../lib/prefs';
import { InfoDot } from './HoverCard';

/** What the quantities behind a drawn history rested on, as the API reports it. */
export interface SeriesAssumption {
  /** Drawn points valued at today's quantity for want of a dated lot. */
  assumedPoints: number;
  /** First and last such point (YYYY-MM-DD), equal when there is only one. */
  firstDate: string;
  lastDate: string;
}

/**
 * The sentence under a curve whose oldest points were never really held.
 *
 * Before the first stored snapshot there is nothing to draw from, so the past is rebuilt:
 * each date takes the price of that day and, for want of a dated lot, the quantity held
 * *today*. The rebuilt stretch therefore says the reader has always owned what they own
 * now, and a change measured from its left end reads years of price appreciation on shares
 * bought last month as growth of their wealth.
 *
 * In the quiet ink, like the notes it sits beside: it describes what the product cannot
 * know about a past that will not change.
 */
export function SeriesAssumptionNote({
  assumption,
  className,
}: {
  assumption?: SeriesAssumption | null;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  if (!assumption || assumption.assumedPoints < 1) return null;
  return (
    <p
      role="status"
      className={clsx('mt-2 flex items-baseline gap-1 text-xs text-ink-soft', className)}
    >
      {t('freshness.assumed', {
        count: assumption.assumedPoints,
        from: formatDate(assumption.firstDate),
        to: formatDate(assumption.lastDate),
      })}
      <InfoDot text={t('freshness.assumedWhy')} />
    </p>
  );
}
