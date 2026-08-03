/**
 * The merchant inside a bank label, offered as a categorization pattern.
 *
 * A bank label is not a merchant name. `CARTE 05/09/25 RELAY 4 CB*0000` and
 * `CB 481203SC RELAY FACT 280419` are the same shop twice, and neither of them is
 * usable as a rule: the date, the terminal number and the invoice reference change
 * on every visit, so a pattern cut from the whole label matches exactly one row.
 * What is stable is the span in the middle, and finding it is all this file does.
 *
 * ## What was read to write this
 *
 * The labels in `auto-categorize.test.ts` (some fifty real ones, kept there because
 * the generic ruleset is tested against them) plus the shapes the owner's account
 * shows. Three families cover them:
 *
 *   CARTE <date> <merchant> [<terminal>] CB*<digits>
 *   CB [<reference>] <merchant> FACT <digits>
 *   VIR|PRLV [SEPA|INST] <merchant> [<free text>]
 *
 * So the extraction is subtractive, never generative: strip the operation words at
 * the front, strip the references around the edges, keep what is left whole. Nothing
 * is shortened to a stem and nothing is looked up in a table of brands, which is the
 * one property that matters here: `BOULANGER` is an electronics chain and
 * `BOULANGERI` a bakery, a 229 EUR store and a 2,40 EUR loaf, and any step that
 * trimmed either towards the other would file one as the other.
 *
 * ## What it does not do
 *
 * The span is kept whole rather than reduced to its first word, so `BOULANG. MIRABEL`
 * stays that one bakery instead of becoming every bakery. That is the cautious
 * direction, and it means the offer sometimes proposes more than the merchant:
 * `POLE EMPLOI DR PDL ALL` carries a branch code the next payment may not.
 *
 * Two things it cannot do at all:
 *
 *  - A transfer has no marker between the payee and the reference the payer typed.
 *    The lowercase cut below catches the common case (`ATELIER GRIFFON Salaire mai 2025`)
 *    because banks write the payee in capitals; a reference written in capitals is
 *    kept and the reader has to shorten it.
 *  - Two different things can arrive under one label. `Café de Paris` reaches the
 *    bank as `CAF DE PARIS`, which after folding is character-for-character the
 *    family-benefit agency's own label. No pattern on the name can separate them.
 *
 * Both are why the caller shows the pattern and lets it be edited before it is saved,
 * and why nothing here is ever saved on its own.
 */

import { normalizeLabel } from './auto-categorize';

/**
 * The words a bank puts in front of the merchant to say how the money moved.
 *
 * A means of payment, never a merchant, which is why they can be dropped without
 * reading what follows. Compared against the uppercased token, so `PayPal` is not one
 * of them and `prlv` is.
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
 * A reference the bank staples on: `481203SC`, `EU204517`, `58210394`, `BB12`.
 *
 * Letters and digits only, at least one digit, at least four characters. The two
 * bounds are what keeps real names out: `G20` is three characters and stays, and any
 * token carrying a dot, a star or an underscore (`KRAKEN.COM`, `ADEO*LEROY`,
 * `UBERFR_EATS`, `S.a.r.l.`) is not alphanumeric and stays too.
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
 * Cuts a shouted name off the mixed-case reference that follows it.
 *
 * `VIR SEPA ATELIER GRIFFON Salaire mai 2025`: the payee is in capitals and the payer's
 * own wording is not, so the first lowercase word after a capitalised one ends the
 * merchant. Guarded on there being a shouted word before it, which is what leaves
 * `PayPal Europe S.a.r.l. et C` alone: its very first word is mixed-case, so there is
 * no transition to read and the whole span is kept.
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
 * The merchant of a bank label as a pattern the rule engine can match, or null when
 * the label yields nothing usable.
 *
 * The answer is a slice of the label itself, normalized the way `matchCategory` and
 * `autoCategorize` normalize what they match against, so a non-null answer always
 * matches the label it came from. `merchant-pattern.test.ts` holds that as an
 * invariant over the whole corpus rather than as a promise made here.
 */
export function suggestMerchantPattern(label: string): string | null {
  let tokens = tokenize(label);

  // Front: the operation words and the references behind them, in any order and as
  // many as there are. `RETRAIT DAB 01/03/26` and `CB 481203SC` are both two rounds.
  let cut = 0;
  while (cut < tokens.length) {
    const token = tokens[cut]!;
    if (!OPERATION_WORDS.has(token.upper) && !isReference(token.text)) break;
    cut++;
  }
  // Everything looked like a prefix: the label is a reference and nothing else, or a
  // merchant that happens to be called `CARTE`. Either way, keep the label whole and
  // let the guards at the bottom decide.
  if (cut < tokens.length) tokens = tokens.slice(cut);

  // End: the card or invoice marker, and what it introduces. A label whose marker
  // comes first names no merchant at all (`CARTE 05/09/25 CB*0000`), and `CB*0000`
  // as a pattern would file every card payment the account ever received.
  const marker = tokens.findIndex((t) => isEndMarker(t.upper));
  if (marker === 0) return null;
  if (marker > 0) tokens = tokens.slice(0, marker);

  tokens = cutAtLowercase(tokens);

  // Tail: the terminal number, the store number, the reference, the year.
  while (tokens.length > 1 && isReference(tokens[tokens.length - 1]!.text)) tokens.pop();

  const first = tokens[0];
  const last = tokens[tokens.length - 1];
  if (!first || !last) return null;
  // Nothing but operation words survived, which happens when the front strip had to
  // give up (a label that is `CARTE` and no more). `CARTE` as a pattern would file
  // every card payment in the account under one category.
  if (tokens.every((t) => OPERATION_WORDS.has(t.upper))) return null;

  // Sliced out of the label rather than joined back together, so the pattern is a
  // substring of the label character for character, whatever whitespace sat between
  // the words. `normalizeLabel` maps each character on its own, so normalizing the
  // slice gives the same span of the normalized label the matcher will read.
  const pattern = normalizeLabel(label.slice(first.start, last.end)).trim();

  // A pattern of one or two characters matches most of an account, and a pattern with
  // no letter in it is a reference that survived. Neither is a merchant.
  if (pattern.length < 3) return null;
  if (!/\p{L}/u.test(pattern)) return null;
  return pattern;
}
