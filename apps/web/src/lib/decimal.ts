/**
 * An amount as the reader typed it, on its way to the API.
 *
 * Every route that writes to a money column takes a decimal string, and this is where the
 * browser stops turning one into a float first: a `Number(value)` is invisible on 12,50
 * and is not on the eighteen decimals of a quantity of coins.
 *
 * Only punctuation is normalized, never the digits: the spaces an amount is grouped with
 * (ordinary, no-break, and the narrow one Badlen prints and a copy off its screens brings
 * along) and a trailing euro sign are dropped, and the comma is the decimal separator.
 * Anything else is passed through untouched for the API to accept or refuse; guessing
 * here would be exactly the silent alteration this exists to avoid. "1.234,56" carries
 * two separators and nothing says which one groups, so it reaches the API as typed and is
 * refused there.
 */
export function decimalInput(typed: string): string | undefined {
  const value = typed
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(/€$/, '')
    .replace(',', '.');
  if (value === '') return undefined;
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
export function optionalDecimalInput(typed: string): string | undefined {
  const value = decimalInput(typed);
  return value === undefined || Number(value) === 0 ? undefined : value;
}

/**
 * The same reading, for a figure that travels as a JSON number or feeds a calculator:
 * `undefined` when blank, `NaN` when it is not a plain decimal, so a caller can refuse it
 * instead of sending `null` for it.
 */
export function decimalNumber(typed: string): number | undefined {
  const value = decimalInput(typed);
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
