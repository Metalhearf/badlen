import type { TFunction } from 'i18next';
import { useQuery } from '@tanstack/react-query';
import {
  TIMELINE_CATEGORIES,
  type DatePrecision,
  type TimelineCategory,
  type TimelineItem,
  type TimelineResponse,
} from '@badlen/shared';
import { api } from './api';
import { qk } from './queryKeys';
import { dateLocale } from './preferences';
import { usePersistentState } from './usePersistentState';

export function useTimeline(enabled = true) {
  return useQuery({
    queryKey: qk.timeline(),
    queryFn: () => api.get<TimelineResponse>('/timeline'),
    enabled,
  });
}

/** Ten account openings and five goals say nothing a curve does not already show. */
const CHART_DEFAULT: TimelineCategory[] = TIMELINE_CATEGORIES.filter(
  (c) => c !== 'account' && c !== 'goal',
);

/**
 * The categories shown, one choice for the frise and every chart, kept in this browser: the
 * demonstration refuses every write, and this is a way of reading rather than a fact.
 * Null until the reader touches it, so the frise opens on everything and a chart on less.
 */
export function useTimelineFilter(scope: 'frise' | 'charts') {
  const [stored, setStored] = usePersistentState<TimelineCategory[] | null>(
    'badlen:timeline:categories',
    null,
  );
  const shown = stored ?? (scope === 'frise' ? [...TIMELINE_CATEGORIES] : CHART_DEFAULT);
  const setShown = (next: TimelineCategory[]) =>
    setStored(TIMELINE_CATEGORIES.filter((c) => next.includes(c)));
  return { shown, setShown };
}

/** A `YYYY-MM-DD` as a UTC instant, the scale every chart axis here is drawn on. */
export const dayTime = (iso: string): number => Date.parse(`${iso}T00:00:00.000Z`);

/** A date said as precisely as it was stated: `15 juin 1988`, `oct. 2015`, `2010`. */
export function formatPrecise(iso: string, precision: DatePrecision): string {
  if (precision === 'year') return iso.slice(0, 4);
  return new Intl.DateTimeFormat(dateLocale(), {
    ...(precision === 'day' ? { day: 'numeric' } : {}),
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dayTime(iso));
}

/** When an item happened, its end included: `vers 2010`, `sept. 2010 → aujourd'hui`. */
export function whenText(t: TFunction, item: TimelineItem): string {
  const start = formatPrecise(item.date, item.precision);
  const first = item.approximate ? t('timeline:when.about', { date: start }) : start;
  if (item.ongoing) return t('timeline:when.ongoing', { start: first });
  if (!item.end) return first;
  return t('timeline:when.until', {
    start: first,
    end: formatPrecise(item.end, item.endPrecision ?? 'day'),
  });
}

/** What the item is: its type, then the record or the note it names. */
export function itemLabel(t: TFunction, item: TimelineItem): string {
  // A loan and a goal are named by the reader for what they are: "Prêt · Prêt studio" says it twice.
  if (item.name && NAMED_BY_THEMSELVES.has(item.type)) return item.name;
  const type = typeLabel(t, item.type);
  return item.name ? `${type} · ${item.name}` : type;
}

const NAMED_BY_THEMSELVES = new Set(['credit.loan', 'goal.due']);

export function typeLabel(t: TFunction, type: string): string {
  return t(`timeline:type.${type}`, { defaultValue: t('timeline:type.other.other') });
}

/** The second line: the reader's note, or the age a profile date is set at. */
export function itemDetail(t: TFunction, item: TimelineItem): string | null {
  if (item.age !== null) return t('timeline:age', { count: item.age });
  return item.note;
}

export function sourceText(t: TFunction, item: TimelineItem): string {
  return t(`timeline:source.${item.source}`, { name: item.name ?? '' });
}

/** Whole months from today's month to the month of `iso`. */
export function monthsFromNow(iso: string, now: Date = new Date()): number {
  return (
    (Number(iso.slice(0, 4)) - now.getUTCFullYear()) * 12 +
    (Number(iso.slice(5, 7)) - 1 - now.getUTCMonth())
  );
}

/** `dans 6 mois`, `dans 25 ans et 8 mois`, `il y a 2 ans`. */
export function delayText(t: TFunction, months: number): string {
  const n = Math.abs(months);
  const years = Math.floor(n / 12);
  const rest = n % 12;
  const span =
    years === 0
      ? t('timeline:delay.months', { count: rest })
      : rest === 0
        ? t('timeline:delay.years', { count: years })
        : t('timeline:delay.both', {
            years: t('timeline:delay.years', { count: years }),
            months: t('timeline:delay.months', { count: rest }),
          });
  if (months === 0) return t('timeline:delay.thisMonth');
  return t(months > 0 ? 'timeline:delay.in' : 'timeline:delay.ago', { span });
}

/** The reader's age in whole years on `iso`. */
export function ageOn(birthDate: string, iso: string): number {
  const age = Number(iso.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return iso.slice(5) < birthDate.slice(5) ? age - 1 : age;
}

/**
 * How a series moved across `time`: the last row before it against the first row at or
 * after it. Null at either end of the series.
 */
export function jumpAt<T extends { date: string }>(
  rows: T[],
  time: number,
  pick: (row: T) => Record<string, number>,
): Record<string, number> | null {
  const next = rows.findIndex((r) => dayTime(r.date.slice(0, 10)) >= time);
  if (next <= 0) return null;
  const after = pick(rows[next]!);
  const before = pick(rows[next - 1]!);
  return Object.fromEntries(Object.keys(after).map((k) => [k, after[k]! - before[k]!]));
}
