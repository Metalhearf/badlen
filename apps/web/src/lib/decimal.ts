import type { Locale } from '@badlen/shared';

/**
 * An amount as the reader typed it, on its way to the API as a decimal string, read in the
 * reader's Badlen language. No `Number()`: harmless on 12,50, not on eighteen decimals.
 *
 * Only punctuation is normalized: grouping spaces (ordinary, no-break, narrow) and a euro
 * sign at either end go, so a figure copied off a screen pastes back. French: comma or a
 * lone dot is decimal. English: dot is decimal, a comma only groups thousands. Anything
 * ambiguous ("1.234,56" in English, "12,5" in English) passes untouched for the API to
 * refuse.
 */
export function decimalInput(typed: string, locale: Locale): string | undefined {
  let value = typed.replace(/[\s\u00a0\u202f]/g, '').replace(/^(-?)€|€$/g, '$1');
  if (value === '') return undefined;
  if (locale === 'fr') {
    if (!value.includes('.')) value = value.replace(',', '.');
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(value)) {
    value = value.replace(/,/g, '');
  }
  const signed = value.startsWith('-');
  const body = signed ? value.slice(1) : value;
  const padded = body.startsWith('.') ? `0${body}` : body;
  const trimmed = padded.endsWith('.') ? padded.slice(0, -1) : padded;
  return signed ? `-${trimmed}` : trimmed;
}

/** A stored figure as the reader types it back: `0,2` in French, the inverse of the above. */
export const decimalText = (value: number, locale: Locale): string =>
  locale === 'fr' ? String(value).replace('.', ',') : String(value);

/**
 * An exact stored decimal (`'12.50'`) as an edit box opens on it: the reader's separator,
 * every digit kept. `decimalText` takes a number and would drop a trailing zero.
 */
export const seedDecimal = (value: string | null | undefined, locale: Locale): string =>
  value == null ? '' : locale === 'fr' ? value.replace('.', ',') : value;

/** The same, for a field whose zero means "not filled in" (an amount invested of 0). */
export function optionalDecimalInput(typed: string, locale: Locale): string | undefined {
  const value = decimalInput(typed, locale);
  return value === undefined || Number(value) === 0 ? undefined : value;
}

/**
 * The same reading as a number: `undefined` when blank, `NaN` when not a plain decimal,
 * so a caller can refuse it.
 */
export function decimalNumber(typed: string, locale: Locale): number | undefined {
  const value = decimalInput(typed, locale);
  if (value === undefined) return undefined;
  return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
}

/** A whole count: digits only, so "1 200" and "1,5" are refused, not guessed. */
export function countInput(typed: string): number | undefined {
  const value = typed.trim();
  if (value === '') return undefined;
  return /^-?\d+$/.test(value) ? Number(value) : NaN;
}
