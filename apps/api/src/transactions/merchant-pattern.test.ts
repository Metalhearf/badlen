// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { normalizeLabel } from './auto-categorize';
import { suggestMerchantPattern } from './merchant-pattern';

/**
 * What the offer proposes, on the shapes a statement really carries.
 *
 * The table is the specification: `merchant-pattern.ts` answers to these rows and not to
 * a description of them. They come from the corpus `auto-categorize.test.ts` already
 * holds, plus a handful of other shapes, and every one of them is written in the form a
 * bank prints: the merchant is invented, the shape around it is not.
 */
const CASES: Array<[label: string, pattern: string | null]> = [
  // The two shapes that cover most of a card statement: the date and the terminal
  // number go, the invoice reference goes, and both readings of one shop agree.
  ['CARTE 05/09/25 RELAY 4 CB*0000', 'RELAY'],
  ['CB 481203SC RELAY FACT 280419', 'RELAY'],
  ['CARTE 21/11/24 MANUCURIST CB*0000', 'MANUCURIST'],
  ['CB FRANPRIX 1024 FACT 181119', 'FRANPRIX'],
  ['CARTE 09/05/23 MONOPRIX CB*0000', 'MONOPRIX'],
  ['CARTE 21/09/25 SANEF 4 CB*0000', 'SANEF'],
  ['CB MCDONALDS 115 2', 'MCDONALDS'],
  ['CB DECATHLON 4', 'DECATHLON'],
  ['CB BLIZZARD EU204517', 'BLIZZARD'],
  // The span is kept whole, never reduced to its first word: this is one bakery and
  // not every bakery, and one Uber service and not the other.
  ['CB BOULANG. MIRABEL FACT 150122', 'BOULANG. MIRABEL'],
  ['CB UBER *EATS FACT 010121', 'UBER *EATS'],
  ['CB UBER *TRIP FACT 040821', 'UBER *TRIP'],
  ['CB BRASSERIE LA COMETE FACT 130821', 'BRASSERIE LA COMETE'],
  ['CB PHARMACIE DU LAVOIR 2', 'PHARMACIE DU LAVOIR'],
  ['CARTE 11/05/24 ADEO*LEROY MERLIN CB*0000', 'ADEO*LEROY MERLIN'],
  ['CARTE 12/07/23 SNCF INTERNET CB*0000', 'SNCF INTERNET'],
  ['CARTE 12/07/25 DISNEYLAND PARIS CB*0000', 'DISNEYLAND PARIS'],
  ['CB SPOTIFY FRANCE FACT 090120', 'SPOTIFY FRANCE'],
  ['CB AMAZON PRIME FR 2', 'AMAZON PRIME FR'],
  ['CB AMAZON WEB SERVICES', 'AMAZON WEB SERVICES'],
  ['CB COSTCO FRANCE', 'COSTCO FRANCE'],
  ['CB HEETCH PARIS', 'HEETCH PARIS'],
  ['CB TAXIFY', 'TAXIFY'],
  ['CB LA BINOUZE', 'LA BINOUZE'],
  ['DOCTOLIB* DR AUBIER', 'DOCTOLIB* DR AUBIER'],
  // Direct debits and transfers, the third shape. `SEPA` and `INST` are operation
  // words like `CARTE` and go with it.
  ['PRLV FREE TELECOM', 'FREE TELECOM'],
  ['PRLV ELECTRICITE DE FRANCE', 'ELECTRICITE DE FRANCE'],
  ['PRLV SEPA OVH SAS', 'OVH SAS'],
  ['VIR INST AGENCE IMMO LOYERS', 'AGENCE IMMO LOYERS'],
  ['VIR SEPA DGFIP FINANCES PUBLIQU', 'DGFIP FINANCES PUBLIQU'],
  ['VIR SEPA MR JEAN DUPONT', 'MR JEAN DUPONT'],
  ['VIR SEPA LEROY REMBOURSEMENT 10/22', 'LEROY REMBOURSEMENT'],
  ['VIR SEPA PARQUET DIRECT VRT PARQUET DIRECT 58210394', 'PARQUET DIRECT VRT PARQUET DIRECT'],
  // The payee is shouted and the wording the payer typed is not, so the case tells
  // them apart. This is the one case where a transfer narrows to the merchant.
  ['VIR SEPA ATELIER GRIFFON Salaire mai 2025', 'ATELIER GRIFFON'],
  // And the guard on that cut: a merchant whose own name is mixed-case has no
  // transition to read, so the whole span is kept rather than emptied.
  ['PRLV PayPal Europe S.a.r.l. et C', 'PAYPAL EUROPE S.A.R.L. ET C'],
  ['VIR SEPA Chez Léa Café', 'CHEZ LEA CAFE'],
  // A label the extraction narrows for the wrong reason, kept here so the miss is on
  // the record: `DR PDL ALL` is a branch of the agency, not part of its name, and
  // `PARIS 12` is an arrondissement. Both stay in the pattern (the branch) or fall
  // out of it (the number) for reasons that have nothing to do with what they mean.
  ['VIR SEPA POLE EMPLOI DR PDL ALL', 'POLE EMPLOI DR PDL ALL'],
  ['PRLV ACBD FITNESS GRAND CERF PARIS 12', 'ACBD FITNESS GRAND CERF PARIS'],
  [
    'PRLV SEPA DIRECTION GENERALE DES FINANCE SOLDE IMPOT REVENUS 2024',
    'DIRECTION GENERALE DES FINANCE SOLDE IMPOT REVENUS',
  ],
  // No operation word to strip, so the reference chunks at the front survive: this is
  // the shape the extraction reads worst, and the editable field is what answers it.
  ['BB12 K40X QPLM ZRTW KRAKEN.COM', 'QPLM ZRTW KRAKEN.COM'],
  // A withdrawal names a cash machine, not a merchant. It is offered all the same,
  // because the generic ruleset already files every `RETRAIT` and so one never
  // reaches this offer uncategorized.
  ['RETRAIT DAB 01/03/26 VALFLEURY CE CB*0000', 'VALFLEURY CE'],
  // Nothing usable: no merchant between the operation words and the card marker, a
  // label that is a reference and no more, a span too short to mean anything.
  ['CARTE 05/09/25 CB*0000', null],
  ['CB FACT 280419', null],
  ['CARTE', null],
  ['VIR SEPA', null],
  ['CB 4', null],
  ['CB 12345678', null],
  ['', null],
  ['   ', null],
];

describe('suggestMerchantPattern', () => {
  it.each(CASES)('%s -> %s', (label, expected) => {
    expect(suggestMerchantPattern(label)).toBe(expected);
  });

  /**
   * The one property the caller depends on: a pattern that came out of a label
   * matches that label.
   *
   * `autoCategorize` matches a rule by `normalizeLabel(label).includes(needle)`, so a
   * pattern that is not a substring of the normalized label would create a rule that
   * files everything except the operation the reader was looking at. The pattern is
   * sliced out of the label rather than rebuilt from its words precisely so this
   * holds, whatever whitespace sat between them.
   */
  it('always matches the label it came from', () => {
    for (const [label] of CASES) {
      const pattern = suggestMerchantPattern(label);
      if (pattern === null) continue;
      expect(normalizeLabel(label)).toContain(pattern);
    }
  });

  it('slices rather than rebuilds, so doubled spaces do not break the match', () => {
    const label = 'CB   UBER  *EATS   FACT 010121';
    const pattern = suggestMerchantPattern(label);
    expect(pattern).toBe('UBER  *EATS');
    expect(normalizeLabel(label)).toContain(pattern!);
  });
});

/**
 * The electronics chain and the bakery.
 *
 * `BOULANGER` sells televisions and `BOULANGERI` (truncated by the bank) sells bread:
 * a 229 EUR purchase and a 2,40 EUR one, sharing nine characters. Anything that
 * shortened either towards the other would file one under the other, which is why
 * nothing here trims a word to a stem.
 *
 * The honest half: the rule engine matches a pattern as a substring, so a rule on
 * `BOULANGER` does match the bakery's label too. The extraction cannot fix that, and
 * does not pretend to; what it does is never propose the shorter of the two for the
 * longer one, and the offer states how many other operations a pattern would take.
 */
describe('the two Boulanger', () => {
  it('proposes different patterns for the chain and the bakery', () => {
    const chain = suggestMerchantPattern('CARTE 03/01/25 BOULANGER CB*0000');
    const bakery = suggestMerchantPattern('CB BOULANGERI AUBEPINE FACT 150122');
    expect(chain).toBe('BOULANGER');
    expect(bakery).toBe('BOULANGERI AUBEPINE');
    expect(chain).not.toBe(bakery);
  });

  it('never proposes the chain for the bakery, whichever way the bank writes it', () => {
    for (const label of [
      'CB BOULANGERI AUBEPINE FACT 150122',
      'CARTE 04/02/25 BOULANGERIE MIRABEL CB*0000',
      'CB BOULANG. MIRABEL FACT 150122',
    ]) {
      expect(suggestMerchantPattern(label)).not.toBe('BOULANGER');
    }
  });
});

/**
 * The truncation nobody can undo.
 *
 * `Café de Paris` reaches the statement as `CAF DE PARIS`, which after folding is
 * character-for-character the family-benefit agency's own label. The two produce the
 * same pattern, and they have to: the labels are the same string. This test exists so
 * the limit is recorded rather than discovered, and it is why the caller shows the
 * pattern for editing instead of saving it.
 */
describe('a label two different things share', () => {
  it('proposes the same pattern for the café and the agency', () => {
    expect(suggestMerchantPattern('CB CAF DE PARIS FACT 180521')).toBe('CAF DE PARIS');
    expect(suggestMerchantPattern('VIR SEPA CAF DE PARIS')).toBe('CAF DE PARIS');
  });
});
