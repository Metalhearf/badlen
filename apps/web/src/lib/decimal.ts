/**
 * An amount as the reader typed it, on its way to the API.
 *
 * Every route that writes to a money column takes a decimal string, and this is where the
 * browser stops turning one into a float first: a `Number(value)` is invisible on 12,50
 * and is not on the eighteen decimals of a quantity of coins.
 *
 * Only punctuation is normalized, never the digits. Anything else is passed through
 * untouched for the API to accept or refuse; guessing here would be exactly the silent
 * alteration this exists to avoid.
 */
export function decimalInput(typed: string): string | undefined {
  const value = typed.trim().replace(',', '.');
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
