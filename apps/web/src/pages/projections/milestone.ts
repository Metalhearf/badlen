import { useTranslation } from 'react-i18next';
import { formatEur, formatNumber } from '../../lib/format';
import { dateFormatter, dateLocale } from '../../lib/preferences';

/** One rung of the ladder, as the server hands it over. */
export interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
  // Share of French households below this figure (Insee deciles); null on a rung that
  // stands for itself.
  share: number | null;
  custom: boolean;
}

/**
 * "4 600 €", "148 100 €", "1 M€", "1,5 M€" -- and "€4,600", "€1m" in English. Exact below
 * the million, since the deciles are not round ("78 k€" is no figure a reader can look
 * up). Through `formatEur`, like the `eurAxis` beside it, so English never reads "1 M€".
 */
export function formatThreshold(v: number): string {
  if (v >= 1_000_000) return formatEur(v, { compact: true });
  return formatEur(v, { decimals: Number.isInteger(v) ? 0 : 2 });
}

/**
 * How far ahead this page dates anything: the horizon the curve above is drawn to. The
 * server's own thousand-year ceiling only guards `Date`, and put "avr. 2149" under the
 * million for a reader holding a current account.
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
  return dateFormatter(dateLocale(), { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

/**
 * What a rung stands for: the share of households it puts the reader ahead of ("devant
 * 30 % des ménages"), or that they set it themselves. A place in a real distribution, not
 * a round number congratulating itself.
 */
export function useMilestoneCaption(): (m: Milestone) => string {
  const { t } = useTranslation('analytics');
  return (m) => {
    if (m.custom) return t('projections.scale.own');
    // Undefined too: an older server's answer must not take the card down.
    if (m.share === null || m.share === undefined)
      return t(m.threshold === 1_000_000 ? 'projections.scale.million' : 'projections.scale.round');
    if (m.share === 50) return t('projections.scale.half');
    return t('projections.scale.share', { share: formatNumber(m.share) });
  };
}
