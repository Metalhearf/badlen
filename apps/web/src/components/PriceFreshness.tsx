import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { formatDate } from '../lib/prefs';

/** What a total rests on, as the API reports it alongside every valued figure. */
export interface Pricing {
  pricedHoldings: number;
  unpricedHoldings: number;
  /** Oldest price date the total rests on (YYYY-MM-DD), null when nothing is priced. */
  asOf: string | null;
}

/**
 * How old a price may be before it is worth saying so. Markets close for the
 * weekend and for the odd bank holiday, so a Friday close read on a Tuesday
 * morning is normal and must not raise an alarm the reader learns to ignore.
 * Four days would fire on a long weekend; five clears it.
 */
export const PRICE_STALE_AFTER_DAYS = 5;

/** Whole days between a YYYY-MM-DD price date and today. */
export function priceAgeDays(asOf: string, now: Date = new Date()): number {
  const then = new Date(`${asOf}T00:00:00Z`).getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((today - then) / 86_400_000));
}

/**
 * The sentence under a total that says what the total does not say by itself:
 * how many lines it could not value, and how old the oldest price behind it is.
 * Renders nothing when everything is priced and fresh, so a healthy portfolio
 * carries no permanent warning.
 */
export function PriceFreshnessNote({
  pricing,
  className,
}: {
  pricing: Pricing | undefined;
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  if (!pricing) return null;

  const parts: string[] = [];
  if (pricing.unpricedHoldings > 0) {
    parts.push(t('freshness.unpriced', { count: pricing.unpricedHoldings }));
  }
  const age = pricing.asOf ? priceAgeDays(pricing.asOf) : null;
  if (pricing.asOf && age !== null && age >= PRICE_STALE_AFTER_DAYS) {
    parts.push(t('freshness.stale', { date: formatDate(pricing.asOf), count: age }));
  }
  if (parts.length === 0) return null;

  // A missing price makes the total plainly incomplete, which is worth the alarm
  // colour. An old price is a caveat, not a fault, and stays in the quiet ink so
  // the loud version keeps meaning something.
  return (
    <p
      role="status"
      className={clsx(
        'mt-2 text-xs',
        pricing.unpricedHoldings > 0 ? 'text-negative' : 'text-ink-soft',
        className,
      )}
    >
      {parts.join(' ')}
    </p>
  );
}
