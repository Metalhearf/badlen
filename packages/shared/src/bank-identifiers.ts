/**
 * The two identifiers a bank account carries besides its name: an IBAN and a BIC.
 *
 * Not encrypted at rest: an IBAN is an identifier printed on every RIB, not a capability
 * like the TOTP secret or the provider keys. Encryption would guard only a dump without
 * its environment file, at the cost of a column that dies with the key. The real risk is
 * screenshots, hence `maskIban` by default.
 */

/** An IBAN as it is stored and checked: upper case, and without the spaces people type. */
export function normalizeIban(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * Whether this is an IBAN, by ISO 13616: two letters of country, two check digits, up to
 * thirty more characters, passing mod-97, which catches every single slip and adjacent
 * transposition without a per-country length table.
 */
export function isValidIban(input: string): boolean {
  const iban = normalizeIban(input);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  return mod97(iban.slice(4) + iban.slice(0, 4)) === 1;
}

/**
 * The mod-97 of a rearranged IBAN, letters read as alphabet position plus nine, a few
 * digits at a time: the whole number reaches sixty-four digits.
 */
function mod97(rearranged: string): number {
  let remainder = 0;
  for (const char of rearranged) {
    const digits = char >= 'A' ? String(char.charCodeAt(0) - 55) : char;
    remainder = Number(String(remainder) + digits) % 97;
  }
  return remainder;
}

/** An IBAN in the groups of four every bank prints it in, which is how it is read aloud. */
export function formatIban(input: string): string {
  return (normalizeIban(input).match(/.{1,4}/g) ?? []).join(' ');
}

/**
 * An IBAN with its middle taken out. The tail is the last printed group, not four flat: a
 * French IBAN is twenty-seven long, and a flat four strands a digit, `•••0 189`.
 */
export function maskIban(input: string): string {
  const iban = normalizeIban(input);
  if (iban.length <= 8) return formatIban(iban);
  const tail = iban.length % 4 === 0 ? 4 : iban.length % 4;
  const hidden = '•'.repeat(iban.length - 4 - tail);
  return formatIban(iban.slice(0, 4) + hidden + iban.slice(-tail));
}

/** A BIC as it is stored: upper case, spaces gone. Same shape rule as the IBAN above. */
export function normalizeBic(input: string): string {
  return input.replace(/\s/g, '').toUpperCase();
}

/**
 * Whether this is a BIC, by ISO 9362: four letters of bank, two of country, two of place,
 * and optionally three of branch. A BIC has no checksum, so the shape is all there is.
 */
export function isValidBic(input: string): boolean {
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(normalizeBic(input));
}
