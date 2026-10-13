import { useTranslation } from 'react-i18next';
import { formatEur, formatNumber } from '../../lib/format';
import { dateLocale } from '../../lib/preferences';

/** One rung of the ladder, as the server hands it over. */
export interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
  // Share of French households below this figure, per the Insee deciles the server's
  // ladder is read off. Null on a rung that stands for nothing but itself.
  share: number | null;
  custom: boolean;
}

/**
 * "4 600 €", "148 100 €", "1 M €", "1,5 M €" -- and "€4,600", "€1m" in English.
 *
 * Exact below the million, because the rungs are not round numbers: read through a
 * `Math.round(v / 1000) k€` the fourth decile at 77 900 € prints "78 k€", which is not
 * the figure the reader is compared against and not a figure they can look up.
 * Above it the short form is the honest one: a rung there is round by construction.
 *
 * Both forms are `formatEur`'s, because a rung is drawn across the forward curve and the
 * y-axis beside it is `eurAxis`, which is the same call. Composed here instead, the
 * million read "1 M€" in English too, a French symbol beside an axis saying "€1m".
 */
export function formatThreshold(v: number): string {
  if (v >= 1_000_000) return formatEur(v, { compact: true });
  return formatEur(v, { decimals: Number.isInteger(v) ? 0 : 2 });
}

/**
 * How far ahead this page is willing to date anything.
 *
 * It is the horizon the curve above the ladder is drawn to, and that is the whole of the
 * argument: a rung dated under a chart that stops in forty years is a date the page
 * itself does not draw. The server keeps dating further, up to its own thousand-year
 * ceiling, which is there so a rate a hair above zero cannot overflow a `Date`; read as a
 * reading horizon it put "avr. 2149" under the million for a reader holding a current
 * account, a figure that is arithmetically true and tells nobody anything.
 */
export const PROJECTION_HORIZON_YEARS = 40;

/** Whether a dated rung falls past that horizon, counted in whole months from this one. */
export function beyondHorizon(ym: string, now = new Date()): boolean {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return false;
  const months = (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth());
  return months > PROJECTION_HORIZON_YEARS * 12;
}

// "2021-04" -> "avr. 2021" (or "Apr 2021" in English).
export function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

/**
 * What a rung stands for, in three words: the share of households it puts the reader
 * ahead of, or the fact that they set it themselves.
 *
 * This is the whole point of the ladder. "Vous avez atteint 25 000 €" is a round number
 * congratulating itself; "devant 30 % des ménages" is a place in a real distribution, and
 * it is what makes the low rungs worth drawing for the reader who has 8 000 €.
 */
export function useMilestoneCaption(): (m: Milestone) => string {
  const { t } = useTranslation('analytics');
  return (m) => {
    if (m.custom) return t('projections.scale.own');
    // A missing share reads like a null one, and not like a percentage of nothing: an
    // older server answering this build would otherwise hand `formatNumber` an undefined,
    // and one caption would take the whole card down with it.
    if (m.share === null || m.share === undefined) return t('projections.scale.round');
    if (m.share === 50) return t('projections.scale.half');
    return t('projections.scale.share', { share: formatNumber(m.share) });
  };
}
