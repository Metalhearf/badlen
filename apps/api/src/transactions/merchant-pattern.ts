/**
 * The merchant inside a bank label, offered as a categorization pattern: the date,
 * terminal and invoice reference change on every visit, the middle span does not.
 *
 *   CARTE <date> <merchant> [<terminal>] CB*<digits>
 *   CB [<reference>] <merchant> FACT <digits>
 *   VIR|PRLV [SEPA|INST] <merchant> [<free text>]
 *
 * Subtractive only: strip the operation words and references, keep the rest whole. No
 * stemming, no brand table: `BOULANGER` is an electronics chain and `BOULANGERI` a bakery.
 * A transfer's reference typed in capitals cannot be told from the payee, which is why
 * the caller lets the pattern be edited and never saves it on its own.
 */

import { normalizeLabel } from './auto-categorize';

/**
 * The words a bank puts in front of the merchant to say how the money moved, compared
 * against the uppercased token.
 */
const OPERATION_WORDS = new Set([
  'CARTE',
  'CB',
  'PAIEMENT',
  'PAIMT',
  'ACHAT',
  'VIR',
  'VIRT',
  'VIREMENT',
  'INST',
  'SEPA',
  'RECU',
  'EMIS',
  'PRLV',
  'PRELEVEMENT',
  'RETRAIT',
  'DAB',
  'CHEQUE',
  'CHQ',
  'TIP',
]);

/** A date as a bank writes it inside a label: `05/09/25`, `1/3/2026`. */
const DATE_TOKEN = /^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/;

/** A bare number: the terminal in `RELAY 4`, the store in `FRANPRIX 1024`. */
const NUMBER_TOKEN = /^\d+$/;

/**
 * A reference the bank staples on: `481203SC`, `EU204517`, `58210394`, `BB12`. At least
 * one digit and four characters keep `G20` out; a dot, star or underscore (`KRAKEN.COM`,
 * `ADEO*LEROY`) keeps a name out.
 */
const REFERENCE_TOKEN = /^(?=[a-z0-9]*\d)[a-z0-9]{4,}$/i;

/** Where the merchant span ends: the card marker, or the invoice marker. */
const isEndMarker = (upper: string) => upper === 'FACT' || upper.startsWith('CB*');

const isReference = (text: string) =>
  DATE_TOKEN.test(text) || NUMBER_TOKEN.test(text) || REFERENCE_TOKEN.test(text);

/** A whitespace-separated piece of the label, and where it sits in it. */
interface Token {
  text: string;
  upper: string;
  start: number;
  end: number;
}

function tokenize(label: string): Token[] {
  const tokens: Token[] = [];
  for (const m of label.matchAll(/\S+/g)) {
    const text = m[0];
    tokens.push({ text, upper: text.toUpperCase(), start: m.index, end: m.index + text.length });
  }
  return tokens;
}

/** Carries a capital and no lowercase: the case a bank writes a payee in. */
const isShouted = (text: string) => /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);

/**
 * Cuts a shouted name off the mixed-case reference that follows it:
 * `VIR SEPA ATELIER GRIFFON Salaire mai 2025`. Only after a shouted word, which leaves
 * `PayPal Europe S.a.r.l. et C` whole.
 */
function cutAtLowercase(tokens: Token[]): Token[] {
  for (let i = 1; i < tokens.length; i++) {
    if (!/\p{Ll}/u.test(tokens[i]!.text)) continue;
    if (tokens.slice(0, i).some((t) => isShouted(t.text))) return tokens.slice(0, i);
    return tokens;
  }
  return tokens;
}

/**
 * The merchant of a bank label as a pattern the rule engine can match, or null. Normalized
 * like `matchCategory` reads labels, so a non-null answer always matches the label it
 * came from (`merchant-pattern.test.ts` holds that over the corpus).
 */
export function suggestMerchantPattern(label: string): string | null {
  let tokens = tokenize(label);

  // `RETRAIT DAB 01/03/26` and `CB 481203SC` are both two rounds.
  let cut = 0;
  while (cut < tokens.length) {
    const token = tokens[cut]!;
    if (!OPERATION_WORDS.has(token.upper) && !isReference(token.text)) break;
    cut++;
  }
  // Everything looked like a prefix: keep the label whole and let the guards decide.
  if (cut < tokens.length) tokens = tokens.slice(cut);

  // A label whose marker comes first names no merchant, and `CB*0000` as a pattern would
  // file every card payment.
  const marker = tokens.findIndex((t) => isEndMarker(t.upper));
  if (marker === 0) return null;
  if (marker > 0) tokens = tokens.slice(0, marker);

  tokens = cutAtLowercase(tokens);

  // Tail: the terminal number, the store number, the reference, the year.
  while (tokens.length > 1 && isReference(tokens[tokens.length - 1]!.text)) tokens.pop();

  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  if (!first || !last) return null;
  // `CARTE` alone as a pattern would file every card payment under one category.
  if (tokens.every((t) => OPERATION_WORDS.has(t.upper))) return null;

  // Sliced rather than joined, and `normalizeLabel` maps characters one by one, so the
  // pattern is a span of the normalized label whatever whitespace sat between words.
  const pattern = normalizeLabel(label.slice(first.start, last.end)).trim();

  // Too short to be a merchant, or a reference with no letter that survived.
  if (pattern.length < 3) return null;
  if (!/\p{L}/u.test(pattern)) return null;
  return pattern;
}
