import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import { formatDate } from '../lib/prefs';

/** What a total rests on, as the API reports it alongside every valued figure. */
export interface Pricing {
  pricedHoldings: number;
  unpricedHoldings: number;
  /** Oldest price date the total rests on (YYYY-MM-DD), null when nothing is priced. */
  asOf: string | null;
  /**
   * Currencies, other than the euro, that some of the unpriced lines are quoted in.
   * Nothing converts money, so those lines have a stored quote no total can read: they
   * are missing for a reason no refresh will ever fix, which is worth saying out loud
   * instead of letting the reader press the sync button forever.
   */
  foreignCurrency?: string[];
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

/** What one account reports about the prices its own value rests on. */
export interface PricedRow {
  priceAsOf: string | null;
  unpricedHoldings: number;
  pricedHoldings: number;
  foreignCurrency?: string[];
}

/**
 * Rolls per-account freshness up to the total a table shows, exactly as
 * `freshnessOf` does on the server: `asOf` is the OLDEST of the dates and never
 * the newest, because a sum is only as current as its least current input.
 */
export function aggregatePricing(rows: PricedRow[]): Pricing {
  let pricedHoldings = 0;
  let unpricedHoldings = 0;
  let asOf: string | null = null;
  const currencies = new Set<string>();
  for (const row of rows) {
    pricedHoldings += row.pricedHoldings ?? 0;
    unpricedHoldings += row.unpricedHoldings ?? 0;
    if (row.priceAsOf && (!asOf || row.priceAsOf < asOf)) asOf = row.priceAsOf;
    for (const c of row.foreignCurrency ?? []) currencies.add(c);
  }
  return { pricedHoldings, unpricedHoldings, asOf, foreignCurrency: [...currencies].sort() };
}

/**
 * A short token beside a figure, with the sentence it stands for. A `span`
 * carries no role, so an `aria-label` on one is a name nothing is obliged to
 * read: the sentence goes into the flow instead, visually hidden, and the token
 * itself is hidden from the reader who hears it.
 */
function InlineMark({
  token,
  label,
  className,
}: {
  token: string;
  label: string;
  className: string;
}) {
  return (
    <span className={clsx('ml-1 text-[10px] font-normal', className)} title={label}>
      <span aria-hidden="true">{token}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * A date beside a price that has stopped being refreshed. Silent while the price
 * is current, so it only ever means "look at this one".
 */
export function PriceAgeMark({ date }: { date: string | null }) {
  const { t } = useTranslation('wealth');
  if (!date || priceAgeDays(date) < PRICE_STALE_AFTER_DAYS) return null;
  const shown = formatDate(date);
  return (
    <InlineMark
      token={`(${shown})`}
      label={t('freshness.asOf', { date: shown })}
      className="text-ink-faint"
    />
  );
}

/**
 * The mark beside one figure in a table, where the sentence below a headline
 * total has no room to go. Two voices on purpose, and never colour alone: a
 * missing price makes the figure plainly incomplete and gets the alarm asterisk,
 * an old price is a caveat and shows its date in the quiet ink. Silent when the
 * figure rests on nothing but fresh prices, so a mark always means "look here".
 */
export function PriceFreshnessMark({ pricing }: { pricing: Pricing | undefined }) {
  const { t } = useTranslation('wealth');
  if (!pricing) return null;

  if (pricing.unpricedHoldings > 0) {
    return (
      <InlineMark
        token="*"
        label={t('freshness.incomplete', { count: pricing.unpricedHoldings })}
        className="align-super text-negative"
      />
    );
  }
  return <PriceAgeMark date={pricing.asOf} />;
}

/** What a drawn history rests on, as the API reads it back from each stored point. */
export interface SeriesGap {
  /** Drawn points taken from a valuation that was missing at least one price. */
  incompletePoints: number;
  /** First and last such point (YYYY-MM-DD), equal when there is only one. */
  firstDate: string;
  lastDate: string;
}

/**
 * The sentence under a curve whose points were not all taken on a complete
 * valuation. A point taken while a source was down weighs the lines it could not
 * price at zero, and no later refresh goes back to fix a past day: the hole stays
 * in the history and reads exactly like a real drop.
 *
 * Deliberately in the quiet ink, unlike the note under a live total: this one is
 * about days that have already passed, so it can never be acted upon and never
 * goes away, and a permanent alarm is one the reader learns to stop seeing.
 */
export function SeriesGapNote({ gap, className }: { gap?: SeriesGap | null; className?: string }) {
  const { t } = useTranslation('wealth');
  if (!gap || gap.incompletePoints < 1) return null;
  return (
    <p role="status" className={clsx('mt-2 text-xs text-ink-soft', className)}>
      {t('freshness.gap', {
        count: gap.incompletePoints,
        from: formatDate(gap.firstDate),
        to: formatDate(gap.lastDate),
      })}
    </p>
  );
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
  // Right after the count of missing lines, because it answers the question that
  // count raises. A line quoted elsewhere will never come back on its own, so the
  // reader has to be told to stop waiting for it.
  const foreign = pricing.foreignCurrency ?? [];
  if (foreign.length > 0) {
    parts.push(t('freshness.foreignCurrency', { count: foreign.length, list: foreign.join(', ') }));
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
