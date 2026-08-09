/**
 * The two identifiers a bank account carries besides its name: an IBAN and a BIC.
 *
 * Shared because three surfaces need the same answer about the same string. The API
 * refuses a malformed one on the write route, the accounts screen tells the reader
 * which of the two they mistyped before the round trip, and the same screen draws the
 * IBAN grouped and masked. Three copies of a checksum would be three chances to
 * disagree about whether a given account is storable.
 *
 * **Neither is encrypted at rest, and that is a decision rather than an omission.**
 * `secret-crypto.service.ts` in the API states what `SECRET_ENCRYPTION_KEY` protects
 * and why a crypto wallet's address is deliberately not on the list: an address names
 * an account, it does not open one, and it is public by construction. An IBAN is the
 * same kind of object. Its owner prints it on every RIB they hand to an employer, a
 * landlord and a utility; it is an identifier, not a capability, and the two things
 * this build does encrypt (the TOTP secret, a provider API key) are both capabilities.
 * Encrypting it would buy protection against exactly one attacker -- one holding a
 * database dump without the environment file that sits beside it -- and would cost a
 * column that becomes unreadable the day the key is rotated, with no recovery path of
 * the kind 2FA has. A BIC identifies a bank rather than an account and is public
 * outright.
 *
 * What an IBAN does deserve is not being left lying on the screen: `maskIban` is what
 * the sheet draws by default, and reading the whole of it is a gesture the reader makes
 * on purpose. That is the shoulder-surfing and screenshot risk, which is the one this
 * product actually runs -- a wealth dashboard is something people show each other.
 */

/** An IBAN as it is stored and checked: upper case, and without the spaces people type. */
export function normalizeIban(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * Whether this is an IBAN, by ISO 13616: two letters of country, two check digits, and
 * up to thirty more characters, the whole passing the mod-97 test.
 *
 * The checksum is worth running rather than merely matching a shape. A mistyped digit
 * in an IBAN is the kind of error that stays invisible until money is sent somewhere
 * it should not have gone, and mod-97 catches every single-character slip and every
 * transposition of two neighbours. It is also universal by construction, so an account
 * held in Lisbon or Reykjavik is checked as well as one held in Lille, without this
 * file carrying a table of per-country lengths that would go stale.
 */
export function isValidIban(input: string): boolean {
  const iban = normalizeIban(input);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  return mod97(iban.slice(4) + iban.slice(0, 4)) === 1;
}

/**
 * The mod-97 of a rearranged IBAN, with each letter read as its position in the
 * alphabet plus nine, so A is 10 and Z is 35.
 *
 * Taken a few characters at a time because the number an IBAN spells out has up to
 * sixty-four digits, which no double can hold: the remainder is carried forward, which
 * is the same arithmetic done in one line as in thirty.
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
 * An IBAN with its middle taken out: the country and check digits it starts with, the
 * four characters it ends on, and dots for everything between.
 *
 * Enough to recognise which of two accounts this is, and not enough to be paid from.
 * The kept head is what makes the line readable at a glance -- a reader with a French
 * and a Belgian account tells them apart on the first two letters -- and the kept tail
 * is the convention every bank statement already uses.
 *
 * The tail is the last printed group rather than four characters flat, because an IBAN
 * is rarely a multiple of four long: a French one is twenty-seven, so a four-character
 * tail lands one short of the group boundary and the line comes out reading
 * `•••0 189`, with a digit of the account number stranded among the dots it was
 * supposed to be hidden by.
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
 * Whether this is a BIC, by ISO 9362: four letters of bank, two of country, two of
 * place, and optionally three of branch. Eight characters or eleven, never nine or ten.
 *
 * There is no checksum in a BIC, so the shape is the whole of what can be checked here.
 */
export function isValidBic(input: string): boolean {
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(normalizeBic(input));
}
