import type { Locale } from '@badlen/shared';

/**
 * An amount as the reader typed it, on its way to the API, read in the language the reader
 * chose in Badlen, since that is the one every figure on screen is printed in.
 *
 * Every route that writes to a money column takes a decimal string, and this is where the
 * browser stops turning one into a float first: a `Number(value)` is invisible on 12,50
 * and is not on the eighteen decimals of a quantity of coins.
 *
 * Only punctuation is normalized, never the digits. In both languages the spaces an amount
 * is grouped with (ordinary, no-break, and the narrow one Badlen prints) and a euro sign at
 * either end are dropped, so an amount copied off a Badlen screen pastes back. In French the
 * comma is the decimal separator, and so is a dot alone, which French never groups with. In
 * English the dot is, and a comma only groups thousands ("6,000", "1,234.56").
 *
 * Anything else is passed through untouched for the API to refuse: "1.234,56" in English,
 * "1,234.56" in French, "12,5" in English all have two readings, and guessing between them
 * would be exactly the silent alteration this exists to avoid.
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

/**
 * The same, for a field whose zero means "not filled in": the add cards treat an
 * amount invested of 0 as absent rather than as a line that cost nothing.
 */
export function optionalDecimalInput(typed: string, locale: Locale): string | undefined {
  const value = decimalInput(typed, locale);
  return value === undefined || Number(value) === 0 ? undefined : value;
}

/**
 * The same reading, for a figure that travels as a JSON number or feeds a calculator:
 * `undefined` when blank, `NaN` when it is not a plain decimal, so a caller can refuse it
 * instead of sending `null` for it.
 */
export function decimalNumber(typed: string, locale: Locale): number | undefined {
  const value = decimalInput(typed, locale);
  if (value === undefined) return undefined;
  return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
}

/**
 * A whole count (months, rooms, a year, a port): digits and nothing else. `undefined`
 * when blank, `NaN` otherwise, so "1 200" and "1,5" are refused rather than read as one
 * of the two numbers they could mean.
 */
export function countInput(typed: string): number | undefined {
  const value = typed.trim();
  if (value === '') return undefined;
  return /^-?\d+$/.test(value) ? Number(value) : NaN;
}
