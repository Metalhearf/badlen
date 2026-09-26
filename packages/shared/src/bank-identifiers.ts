/**
 * The two identifiers a bank account carries besides its name: an IBAN and a BIC. Shared
 * because the write route, the pre-check on screen and the masked display all need the
 * same answer about the same string.
 *
 * Neither is encrypted at rest, which is a decision: an IBAN is an identifier and not a
 * capability, printed on every RIB its owner hands out, unlike the TOTP secret and the
 * provider API keys this build does encrypt. Encrypting it would guard against one
 * attacker, holding a database dump without the environment file beside it, and would
 * cost a column that dies with the key, with no recovery path of the kind 2FA has.
 *
 * The risk it does run is shoulder-surfing and screenshots, since a wealth dashboard is
 * something people show each other: `maskIban` is what the sheet draws by default.
 */

/** An IBAN as it is stored and checked: upper case, and without the spaces people type. */
export function normalizeIban(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * Whether this is an IBAN, by ISO 13616: two letters of country, two check digits, and up
 * to thirty more characters, the whole passing the mod-97 test.
 *
 * The checksum rather than the shape alone, because mod-97 catches every single-character
 * slip and every transposition of two neighbours, and it is universal, so no table of
 * per-country lengths has to be kept here.
 */
export function isValidIban(input: string): boolean {
  const iban = normalizeIban(input);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  return mod97(iban.slice(4) + iban.slice(0, 4)) === 1;
}

/**
 * The mod-97 of a rearranged IBAN, with each letter read as its position in the alphabet
 * plus nine. Taken a few characters at a time, carrying the remainder, because the number
 * an IBAN spells out has up to sixty-four digits and no double holds that.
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
 * An IBAN with its middle taken out: enough to recognise which of two accounts this is,
 * and not enough to be paid from.
 *
 * The tail is the last printed group rather than four characters flat, because an IBAN is
 * rarely a multiple of four long: a French one is twenty-seven, so a flat four would land
 * one short of the group boundary and strand a digit among the dots, `•••0 189`.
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
