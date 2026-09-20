import { BCP47 } from '@badlen/shared';
import { dateLocale, formatDate, readDateFormat, type DateFormat } from './prefs';

/**
 * Reading and writing the dates a reader types.
 *
 * There is no `<input type="date">` anywhere in this application. The native box follows
 * the browser locale rather than the reader's own choice, and on a French browser it is a
 * US order as often as not, so the box is a text box and this file is what turns what was
 * typed into a stored `YYYY-MM-DD` day, and back.
 *
 * One rule runs through everything below: **accept every notation, write back only the one
 * the reader chose.** Badlen already displays dates in that notation everywhere else, and a
 * box that then demanded `JJ/MM/AAAA` contradicted three of the four settings on offer.
 * Somebody who reads `2026-01-12` all day and types `12/01/2026` out of habit is understood
 * rather than refused.
 *
 * The price of accepting everything is ambiguity, and it is paid here rather than hidden.
 * `03/04/2026` is the 3rd of April to one reader and the 4th of March to another, and both
 * are real days: nothing about the text decides it. So the reader's own format decides it --
 * never an order of attempts, never the first reading that happens to be a valid day -- and
 * `readDateInput` says out loud, through `ambiguous`, when it had to make that call. A date
 * read the wrong way raises no error at all: it simply saves the wrong day, and the only
 * defence a reader has is seeing what was understood.
 *
 * A two-digit year is the one thing refused. `12/01/98` is 1998 or 2098 and no preference
 * settles which, so there is nothing here to resolve it with: guessing a century on a birth
 * date is exactly the silent mistake the rest of this file exists to prevent.
 */

/** A day as three numbers, before anything has been checked about it. */
interface Reading {
  year: number;
  month: number;
  day: number;
}

const isoOf = (r: Reading): string =>
  `${String(r.year).padStart(4, '0')}-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`;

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
 * Every name a month answers to, in both languages and in both widths.
 *
 * Built from `Intl` rather than typed out, which is what makes the round trip hold: the
 * box writes the month back through `Intl` too, so whatever it displays is a name it can
 * read again. Both languages are always in the table -- a French reader who types `March`
 * meant March, and there is no reason to refuse them.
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
 * Whether the reader's format writes the day before the month, which is what settles an
 * ambiguous `03/04`. ISO writes the month first; a language's own order is asked of `Intl`
 * rather than assumed, so it stays true if a locale is ever added or changed.
 */
export function dayFirst(fmt: DateFormat = readDateFormat()): boolean {
  if (fmt === 'dmy') return true;
  if (fmt === 'iso') return false;
  const parts = new Intl.DateTimeFormat(dateLocale(), {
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
  // Built from the three numbers and not from the string: `new Date('2026-01-12')` is
  // midnight UTC, and the local day it prints is the 11th for every reader west of here.
  return m ? formatDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), fmt) : '';
}

/** A stored day said in full, where nobody can take the month for the day. */
export function spellDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  return new Intl.DateTimeFormat(dateLocale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

/**
 * The readings a text offers, best first.
 *
 * "Best" is the reader's own format and nothing else. The list is ordered before any of it
 * is checked against the calendar, so the answer never depends on which reading happened to
 * land on a real day first -- only the ones that are real days survive, and if two of them
 * do, the reader's format is what picked between them.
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

  // Eight digits in one breath, `12012026` or `20260112`, which is how a date gets typed
  // when nobody wants to reach for the slash key.
  if (tokens.length === 1 && /^\d{8}$/.test(tokens[0]!)) {
    const t = tokens[0]!;
    return [
      ...dayAndMonth(Number(t.slice(0, 2)), Number(t.slice(2, 4)), Number(t.slice(4))),
      { year: Number(t.slice(0, 4)), month: Number(t.slice(4, 6)), day: Number(t.slice(6)) },
    ];
  }

  if (tokens.length !== 3) return [];
  const words = tokens.filter((tk) => !digits(tk));

  // A named month settles the whole thing: the four-digit number is the year, and what is
  // left can only be the day.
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
  // The year is the only part written in full, which is what tells the three apart. Year
  // first is ISO and says its own order; year last leaves the day and the month to the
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
    if (isDay(reading) && !days.includes(iso)) days.push(iso);
  }
  return days.length === 0 ? undefined : { iso: days[0]!, ambiguous: days.length > 1 };
}

/** The same day, for the callers that have nothing to say about ambiguity. */
export const parseDateInput = (text: string, fmt?: DateFormat): string | undefined =>
  readDateInput(text, fmt)?.iso;

/** Why a text was not a day: not a date at all, or a date naming a day there is not. */
export type DateRefusal = 'incomplete' | 'noSuchDay';

/**
 * What a box has to say about text it could not read, or nothing when it read a day.
 *
 * `29/02/2026` and `15/01` are both answered as the empty day, and a screen that says the
 * same sentence about the two is wrong about one of them: the first is a complete date,
 * typed by somebody who is not still typing, and what it needs to be told is that 2026 has
 * no 29th of February.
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
 * Whole days between a stored `YYYY-MM-DD` day and today, never negative.
 *
 * Both ends are taken as UTC calendar days, which is how every date in this
 * application is stored: a price day parsed in local time lands an hour off and
 * turns a same-day figure into a one-day-old one for anybody east of Greenwich.
 * A day in the future reads as 0 rather than as a negative age.
 */
export function ageDays(day: string, now: Date = new Date()): number {
  const then = new Date(`${day}T00:00:00Z`).getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((today - then) / 86_400_000));
}

/** The unit an age is worth saying in, coarsening as it grows. */
export type AgeUnit = 'today' | 'day' | 'month' | 'year';

/**
 * An age in days, told in the largest unit that still says something true.
 *
 * "il y a 1 247 jours" is a fact nobody can read; "il y a 3 ans" is the same fact
 * at the precision the question deserves, because the question a stated value
 * raises is whether it is from this season or from another life. The unit changes
 * at a month and at a year, and both boundaries round down: 45 days is one month
 * and never two, so the age can only ever understate itself and never claim a
 * value is older than it is.
 */
export function ageIn(days: number): { unit: AgeUnit; count: number } {
  if (days === 0) return { unit: 'today', count: 0 };
  if (days < 31) return { unit: 'day', count: days };
  if (days >= 365) return { unit: 'year', count: Math.floor(days / 365) };
  // The average month rather than 30 days, so a year's worth of months stops at
  // eleven and the reader never sees "il y a 12 mois" the day before "il y a 1 an".
  return { unit: 'month', count: Math.max(1, Math.floor(days / 30.44)) };
}

/**
 * Calendar days from the reader's today to a stored `YYYY-MM-DD` day, negative once
 * that day is behind them, and null when the string is not a day.
 *
 * Two decisions, and both are what keeps the figure honest.
 *
 * Calendar days, never elapsed time. A deadline is a day, not an instant: subtracting
 * two timestamps and dividing by 86 400 000 answers "in 0 days" to a reader at 23:00
 * whose deadline is tomorrow morning, because one hour is less than a day. So both
 * ends are reduced to a calendar day first and subtracted only after. Reducing them
 * through `Date.UTC` on the triple, rather than through the local midnights, also
 * makes the division exact across a daylight-saving change, where one of those local
 * days is 23 or 25 hours long.
 *
 * The reader's own days, not UTC's, which is where this parts company with `ageDays`
 * above: `getDate()` and not `getUTCDate()`. How old a quote is belongs to the quote,
 * and is read in the calendar the data is stored in; how long a reader has left
 * belongs to the reader, and somebody in Auckland whose own calendar already says the
 * 1st must not be told the 1st is still tomorrow. The day itself is split rather than
 * parsed, since `new Date('2027-08-01')` is midnight UTC and is already 31/07 for
 * every reader west of Greenwich.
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
 * A delay in days, told in the form that still says something to a reader.
 *
 * A day count is the point of the figure: the owner asked for "dans 487 jours" in as
 * many words, and at a year and a half that is what a horizon is worth saying in.
 * `ageIn` above coarsens at a month instead, for a question of its own (a stated price
 * is either from this season or from another life), but its complaint holds at the far
 * end of this scale too: "il y a 1 247 jours" is a fact nobody can read. Three digits
 * is exactly as far as a day count goes without needing a thousands separator to be
 * read at all, so 999 days is the last one, and past it the figure becomes the years a
 * reader actually plans in: an assurance-vie opened this month matures in 2 922 days.
 *
 * Those years are floored and said as "plus de", never rounded to the nearest. A
 * countdown that rounds up tells a reader they have longer to wait than they do, on a
 * card whose whole point is that withdrawing early costs them something.
 *
 * Today and tomorrow are named rather than counted, so no reader is ever shown "dans
 * 0 jour", and yesterday with them: a day that has just passed is the one case where a
 * negative count would read as an error rather than as a fact.
 */
export function delayIn(days: number): { unit: DelayUnit; count: number } {
  if (days === 0) return { unit: 'today', count: 0 };
  if (days === 1) return { unit: 'tomorrow', count: 1 };
  if (days === -1) return { unit: 'yesterday', count: 1 };
  if (days > 999) return { unit: 'years', count: Math.floor(days / 365.25) };
  if (days < -999) return { unit: 'yearsAgo', count: Math.floor(-days / 365.25) };
  return days > 0 ? { unit: 'days', count: days } : { unit: 'daysAgo', count: -days };
}
