/**
 * An amount as the reader typed it, on its way to the API.
 *
 * Every route that writes to a money column takes a decimal string, and this is
 * where the browser stops turning one into a float first. `Number(value)` used to
 * sit here: it is invisible on 12,50 and it is not on a quantity of coins, where a
 * line typed as 0.123456789012345678 arrived as 0.12345678901234568.
 *
 * Only punctuation is normalized, never the digits: a comma becomes a dot because
 * that is how a French keyboard types a decimal, a bare `.5` gets its zero and a
 * trailing `.` is dropped because both are things people type. Anything else is
 * passed through untouched for the API to accept or refuse; guessing here would put
 * back exactly the silent alteration this replaces.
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
