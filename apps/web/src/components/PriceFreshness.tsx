import { useTranslation } from 'react-i18next';
import clsx from 'clsx';
import type { AssetKind } from '@badlen/shared';
import { formatDate } from '../lib/prefs';

/** What a total rests on, as the API reports it alongside every valued figure. */
export interface Pricing {
  pricedHoldings: number;
  unpricedHoldings: number;
  /** Oldest price date the total rests on (YYYY-MM-DD), null when nothing is priced. */
  asOf: string | null;
  /**
   * The same oldest date per asset kind, as the API breaks it down. Absent on an
   * aggregate built from rows that do not carry the breakdown; the fallback then
   * judges `asOf` against the default threshold.
   */
  asOfByKind?: Record<string, string>;
  /**
   * Currencies, other than the euro, that some of the unpriced lines are quoted in.
   * Nothing converts money, so those lines have a stored quote no total can read: they
   * are missing for a reason no refresh will ever fix, which is worth saying out loud
   * instead of letting the reader press the sync button forever.
   */
  foreignCurrency?: string[];
}

/**
 * How old a quote may be, per asset kind, before it is worth saying so.
 *
 * One threshold for everything cannot be right, because the cadences behind the
 * dates are not comparable. A coin quotes around the clock, so a two-day-old coin
 * price is already the sign that something stopped; a fund publishes one net asset
 * value per business day and often a day late, so a week-old one over a long
 * weekend is unremarkable. A single five-day rule therefore stays silent on the
 * coin exactly when it should speak, and speaks about the fund when there is
 * nothing to say, and a caveat that fires for nothing is a caveat nobody reads.
 *
 * The cost accepted here is this table: four numbers to keep in step with the
 * kinds the product prices. It is worth it because the alternative that is more
 * correct still, deriving each line's threshold from the cadence it is observed
 * to have, is a rule that cannot be stated in one sentence to the reader who sees
 * its result.
 *
 * Shares and ETFs keep the five days the single threshold had: markets close for
 * the weekend and the odd bank holiday, so a Friday close read on a Tuesday
 * morning is normal, and four days would fire on a long weekend.
 */
export const PRICE_STALE_AFTER_DAYS: Record<AssetKind, number> = {
  crypto: 2,
  stock: 5,
  etf: 5,
  fund: 8,
};

/**
 * Threshold for a date whose kind is not known: an aggregate rolled up from rows
 * that carry only one date, or a response from a build that predates the
 * breakdown. Deliberately the share and ETF figure, which is what the single
 * threshold used to be for everything.
 */
export const PRICE_STALE_AFTER_DAYS_DEFAULT = 5;

/** The threshold that applies to one asset kind, defaulting for anything unknown. */
export function staleAfterDays(kind?: string | null): number {
  const known = kind ? PRICE_STALE_AFTER_DAYS[kind as AssetKind] : undefined;
  return known ?? PRICE_STALE_AFTER_DAYS_DEFAULT;
}

/** Whole days between a YYYY-MM-DD price date and today. */
export function priceAgeDays(asOf: string, now: Date = new Date()): number {
  const then = new Date(`${asOf}T00:00:00Z`).getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((today - then) / 86_400_000));
}

/** What one account reports about the prices its own value rests on. */
export interface PricedRow {
  priceAsOf: string | null;
  priceAsOfByKind?: Record<string, string>;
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
  const asOfByKind: Record<string, string> = {};
  for (const row of rows) {
    pricedHoldings += row.pricedHoldings ?? 0;
    unpricedHoldings += row.unpricedHoldings ?? 0;
    if (row.priceAsOf && (!asOf || row.priceAsOf < asOf)) asOf = row.priceAsOf;
    for (const c of row.foreignCurrency ?? []) currencies.add(c);
    // Oldest per kind too, so one coin left behind in one account is not covered
    // up by the same coin refreshed this morning in another.
    for (const [kind, date] of Object.entries(row.priceAsOfByKind ?? {})) {
      const seen = asOfByKind[kind];
      if (!seen || date < seen) asOfByKind[kind] = date;
    }
  }
  return {
    pricedHoldings,
    unpricedHoldings,
    asOf,
    asOfByKind,
    foreignCurrency: [...currencies].sort(),
  };
}

/** One overdue quote, named: which kind, from when, how late against its own rule. */
export interface StaleQuote {
  /** The kind whose quote is overdue, null when the date came without one. */
  kind: AssetKind | null;
  date: string;
  ageDays: number;
  threshold: number;
}

/**
 * The single quote worth naming under a total: the one furthest past the
 * threshold of its own kind, which is not always the oldest one. A coin priced
 * three days ago is four days late against its two-day rule; a fund priced six
 * days ago is two days early against its eight. The older date is the fund's and
 * the fault is the coin's, so naming the oldest would point at the wrong line.
 *
 * Ties go to the older date, so the sentence stays stable rather than flipping
 * between two equally late kinds from one render to the next.
 *
 * Falls back to `asOf` against the default threshold when no breakdown came with
 * the figure, which keeps every caller that only has one date working exactly as
 * it did.
 */
export function stalestQuote(pricing: Pricing, now: Date = new Date()): StaleQuote | null {
  const entries = Object.entries(pricing.asOfByKind ?? {});
  let worst: StaleQuote | null = null;
  for (const [kind, date] of entries) {
    const threshold = staleAfterDays(kind);
    const ageDays = priceAgeDays(date, now);
    if (ageDays < threshold) continue;
    const lateness = ageDays - threshold;
    const worseThanWorst =
      !worst ||
      lateness > worst.ageDays - worst.threshold ||
      (lateness === worst.ageDays - worst.threshold && date < worst.date);
    if (worseThanWorst) worst = { kind: kind as AssetKind, date, ageDays, threshold };
  }
  if (worst) return worst;
  // The breakdown covers every priced line, so once it has spoken and found
  // nothing late, there is nothing `asOf` could add.
  if (entries.length > 0 || !pricing.asOf) return null;
  const ageDays = priceAgeDays(pricing.asOf, now);
  if (ageDays < PRICE_STALE_AFTER_DAYS_DEFAULT) return null;
  return {
    kind: null,
    date: pricing.asOf,
    ageDays,
    threshold: PRICE_STALE_AFTER_DAYS_DEFAULT,
  };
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
 * is current, so it only ever means "look at this one". `kind` picks the cadence
 * the date is held to; without it the line is judged on the default threshold.
 */
export function PriceAgeMark({ date, kind }: { date: string | null; kind?: string | null }) {
  const { t } = useTranslation('wealth');
  if (!date || priceAgeDays(date) < staleAfterDays(kind)) return null;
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
  const stale = stalestQuote(pricing);
  return <PriceAgeMark date={stale?.date ?? null} kind={stale?.kind} />;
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
  // Not the oldest date but the latest one against its own kind's cadence, and it
  // says which kind: the threshold is not the same for all of them, and a reader
  // cannot guess that from a bare date.
  const stale = stalestQuote(pricing);
  if (stale) {
    parts.push(
      stale.kind
        ? t('freshness.staleKind', {
            date: formatDate(stale.date),
            count: stale.ageDays,
            label: t(`positions.kind.${stale.kind}`, { defaultValue: stale.kind }),
            threshold: stale.threshold,
          })
        : t('freshness.stale', { date: formatDate(stale.date), count: stale.ageDays }),
    );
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
