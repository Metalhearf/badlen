import { BCP47, EARLIEST_STATED_DAY } from '@badlen/shared';
import {
  dateFormatter,
  dateLocale,
  formatDate,
  readDateFormat,
  type DateFormat,
} from './preferences';

/**
 * Reading and writing the dates a reader types. No `<input type="date">`: it follows the
 * browser locale, not the reader's choice. Every date box is text, turned into a stored
 * `YYYY-MM-DD` day and back.
 *
 * **Accept every notation, write back only the one the reader chose.** `03/04/2026` is two
 * real days: the reader's own format decides, never an order of attempts, and
 * `readDateInput` reports `ambiguous`, since a wrong reading saves the wrong day silently.
 * A two-digit year is refused: no preference settles its century.
 */

/** A day as three numbers, before anything has been checked about it. */
interface Reading {
  year: number;
  month: number;
  day: number;
}

const isoOf = (r: Reading): string =>
  `${String(r.year).padStart(4, '0')}-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`;

/** A stored day at local midnight; `setFullYear`, since `new Date(8, …)` is 1908. */
function localDay(m: RegExpExecArray): Date {
  const date = new Date(2000, 0, 1);
  date.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return date;
}

/** Day 0 of the next month is the last day of this one, leap years included. */
const monthLength = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

const isDay = (r: Reading): boolean =>
  r.year >= 1 &&
  r.month >= 1 &&
  r.month <= 12 &&
  r.day >= 1 &&
  r.day <= monthLength(r.year, r.month);

/** A word reduced to bare letters, so `Déc.` and `dec` are the same month. */
const fold = (word: string): string =>
  word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z]/g, '');

/**
 * Every name a month answers to, both languages and both widths, built from `Intl` so
 * whatever the box writes back it can read again.
 */
let monthNames: Map<string, number> | undefined;

function monthByName(word: string): number | undefined {
  if (!monthNames) {
    monthNames = new Map();
    for (const tag of Object.values(BCP47)) {
      for (const month of ['long', 'short'] as const) {
        const fmt = new Intl.DateTimeFormat(tag, { month, timeZone: 'UTC' });
        for (let m = 0; m < 12; m += 1)
          monthNames.set(fold(fmt.format(Date.UTC(2026, m, 1))), m + 1);
      }
    }
  }
  return monthNames.get(word);
}

/**
 * Whether the reader's format writes the day before the month, which settles an ambiguous
 * `03/04`. A language's own order is asked of `Intl`.
 */
export function dayFirst(fmt: DateFormat = readDateFormat()): boolean {
  if (fmt === 'dmy') return true;
  if (fmt === 'iso') return false;
  const parts = dateFormatter(dateLocale(), {
    day: '2-digit',
    month: '2-digit',
  }).formatToParts(new Date(2026, 0, 12));
  return parts.findIndex((p) => p.type === 'day') < parts.findIndex((p) => p.type === 'month');
}

/** The letters a date box asks for, in the reader's order. */
export function dateInputPattern(
  words: { day: string; month: string; year: string },
  fmt: DateFormat = readDateFormat(),
): string {
  if (fmt === 'iso') return `${words.year}-${words.month}-${words.day}`;
  return dayFirst(fmt)
    ? `${words.day}/${words.month}/${words.year}`
    : `${words.month}/${words.day}/${words.year}`;
}

/** A stored day, written the way the reader chose to read dates. */
export function renderDateInput(iso?: string | null, fmt: DateFormat = readDateFormat()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  // From the three numbers: `new Date('2026-01-12')` is UTC midnight, the 11th west of here.
  return m ? formatDate(localDay(m), fmt) : '';
}

/** A stored day said in full, where nobody can take the month for the day. */
export function spellDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  return dateFormatter(dateLocale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(localDay(m));
}

/**
 * The readings a text offers, best first: ordered by the reader's format before any is
 * checked against the calendar, so the format, not luck, picks between two real days.
 */
function readings(tokens: string[], fmt: DateFormat): Reading[] {
  const digits = (s: string) => /^\d+$/.test(s);
  const dayAndMonth = (a: number, b: number, year: number): Reading[] =>
    dayFirst(fmt)
      ? [
          { year, month: b, day: a },
          { year, month: a, day: b },
        ]
      : [
          { year, month: a, day: b },
          { year, month: b, day: a },
        ];

  // Eight digits in one breath, `12012026` or `20260112`.
  if (tokens.length === 1 && /^\d{8}$/.test(tokens[0]!)) {
    const t = tokens[0]!;
    return [
      ...dayAndMonth(Number(t.slice(0, 2)), Number(t.slice(2, 4)), Number(t.slice(4))),
      { year: Number(t.slice(0, 4)), month: Number(t.slice(4, 6)), day: Number(t.slice(6)) },
    ];
  }

  if (tokens.length !== 3) return [];
  const words = tokens.filter((tk) => !digits(tk));

  // A named month settles it: four digits are the year, the rest the day.
  if (words.length === 1) {
    const month = monthByName(fold(words[0]!));
    const numbers = tokens.filter(digits);
    const year = numbers.find((n) => n.length === 4);
    const day = numbers.find((n) => n.length !== 4);
    if (month === undefined || year === undefined || day === undefined) return [];
    return [{ year: Number(year), month, day: Number(day) }];
  }
  if (words.length !== 0) return [];

  const [a, b, c] = tokens as [string, string, string];
  // The year is the part written in full: first is ISO, last leaves the order to the
  // reader's format.
  const out: Reading[] = [];
  if (c.length === 4) out.push(...dayAndMonth(Number(a), Number(b), Number(c)));
  if (a.length === 4) out.push({ year: Number(a), month: Number(b), day: Number(c) });
  return out;
}

/** A day as it was typed, and whether the reader's format had to choose it. */
export interface DateReading {
  /** The stored day, `YYYY-MM-DD`. */
  iso: string;
  /** True when the same text was another real day read the other way round. */
  ambiguous: boolean;
}

/** What the reader typed, in whatever notation, as a stored day. */
export function readDateInput(
  text: string,
  fmt: DateFormat = readDateFormat(),
): DateReading | undefined {
  const tokens = text.trim().match(/\p{L}+|\d+/gu);
  if (!tokens) return undefined;
  const days: string[] = [];
  for (const reading of readings(tokens, fmt)) {
    const iso = isoOf(reading);
    // Before 1900 no box may store a day, so `20080415` is never 20 August 415.
    if (isDay(reading) && iso >= EARLIEST_STATED_DAY && !days.includes(iso)) days.push(iso);
  }
  return days.length === 0 ? undefined : { iso: days[0]!, ambiguous: days.length > 1 };
}

/** The same day, for the callers that have nothing to say about ambiguity. */
export const parseDateInput = (text: string, fmt?: DateFormat): string | undefined =>
  readDateInput(text, fmt)?.iso;

/** Why a text was not a day: not a date at all, or a date naming a day there is not. */
export type DateRefusal = 'incomplete' | 'noSuchDay';

/**
 * What a box has to say about text it could not read: `29/02/2026` is a complete date
 * naming no day, unlike `15/01`, still being typed.
 */
export function dateRefusal(
  text: string,
  fmt: DateFormat = readDateFormat(),
): DateRefusal | undefined {
  if (readDateInput(text, fmt)) return undefined;
  const tokens = text.trim().match(/\p{L}+|\d+/gu);
  return tokens && readings(tokens, fmt).length > 0 ? 'noSuchDay' : 'incomplete';
}

/**
 * Whole days between a stored `YYYY-MM-DD` day and today, never negative, both ends as UTC
 * calendar days as stored: in local time a same-day price reads a day old east of
 * Greenwich.
 */
export function ageDays(day: string, now: Date = new Date()): number {
  const then = new Date(`${day}T00:00:00Z`).getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((today - then) / 86_400_000));
}

/** The unit an age is worth saying in, coarsening as it grows. */
export type AgeUnit = 'today' | 'day' | 'month' | 'year';

/**
 * An age in days, told in the largest unit that still says something true: "il y a 3 ans",
 * not "il y a 1 247 jours". Both boundaries round down, so an age never overstates itself.
 */
export function ageIn(days: number): { unit: AgeUnit; count: number } {
  if (days === 0) return { unit: 'today', count: 0 };
  if (days < 31) return { unit: 'day', count: days };
  if (days >= 365) return { unit: 'year', count: Math.floor(days / 365) };
  // The average month, so "il y a 12 mois" never precedes "il y a 1 an".
  return { unit: 'month', count: Math.max(1, Math.floor(days / 30.44)) };
}

/**
 * Calendar days from the reader's today to a stored `YYYY-MM-DD` day, negative once past,
 * null when not a day.
 *
 * Calendar days, not elapsed time: at 23:00, a deadline tomorrow morning is one day away,
 * not zero. Both ends reduced through `Date.UTC` on the triple, which stays exact across a
 * daylight-saving change.
 *
 * The reader's days, unlike `ageDays`: `getDate()`, so Auckland's 1st is not called
 * tomorrow. The day is split, not parsed: `new Date('2027-08-01')` is 31/07 west of
 * Greenwich.
 */
export function daysUntil(day: string, now: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return null;
  const target = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86_400_000);
}

/** The form a delay is worth saying in, on either side of today. */
export type DelayUnit =
  'today' | 'tomorrow' | 'days' | 'years' | 'yesterday' | 'daysAgo' | 'yearsAgo';

/**
 * A delay in days, told in a form a reader can use: days up to 999 ("dans 487 jours", as
 * asked), then floored years said as "plus de", never rounded up on a card about the cost
 * of withdrawing early. Today, tomorrow and yesterday are named, never "dans 0 jour".
 */
export function delayIn(days: number): { unit: DelayUnit; count: number } {
  if (days === 0) return { unit: 'today', count: 0 };
  if (days === 1) return { unit: 'tomorrow', count: 1 };
  if (days === -1) return { unit: 'yesterday', count: 1 };
  if (days > 999) return { unit: 'years', count: Math.floor(days / 365.25) };
  if (days < -999) return { unit: 'yearsAgo', count: Math.floor(-days / 365.25) };
  return days > 0 ? { unit: 'days', count: days } : { unit: 'daysAgo', count: -days };
}
