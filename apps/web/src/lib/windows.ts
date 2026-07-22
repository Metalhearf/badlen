import type { TimeWindow } from '@badlen/shared';

/** Short labels for time windows (chart badges). */
export const WINDOW_LABELS_SHORT: Record<TimeWindow, string> = {
  '24h': '24h',
  '7d': '7J',
  '1m': '1M',
  '3m': '3M',
  ytd: 'YTD',
  '1y': '1A',
  all: 'Tout',
};

/** Long labels for time windows (Settings preferences). */
export const WINDOW_LABELS_LONG: Record<TimeWindow, string> = {
  '24h': '24 heures',
  '7d': '7 jours',
  '1m': '1 mois',
  '3m': '3 mois',
  ytd: 'Depuis janvier',
  '1y': '1 an',
  all: 'Tout',
};
