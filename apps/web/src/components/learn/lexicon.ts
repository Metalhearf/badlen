import { termSlug } from './crossRefs';

/**
 * Which idea each word of the vocabulary belongs to.
 *
 * The Learn area used to carry two lists of the same subject: eleven concept cards that
 * explained an idea, and sixty alphabetical glossary rows that defined a word. A reader
 * who met "assurance-vie" on a card had to go and find it under A on another tab, and a
 * reader browsing the glossary met "duration" between "droits de mutation" and "écart de
 * suivi", which is an order that carries no meaning at all. The alphabet is only a good
 * order when you already know the word you are looking for, and someone learning what a
 * PEA is does not.
 *
 * So the two lists became one page, and this file is the join: each concept card carries
 * the terms that belong under it, and every one of the sixty is filed exactly once.
 * Nothing was dropped in the move, which is what `lexicon.test.ts` is there to keep true:
 * a term added to `learn.json` and forgotten here fails the build rather than quietly
 * ceasing to exist on screen. Five cards were written for the terms that had no idea to
 * sit under, rather than leaving them in a leftovers pile.
 *
 * Written in code and not in the locale files, and keyed by the term in both languages,
 * for the two reasons `crossRefs.ts` gives next door: what belongs under what is a fact
 * about the content and not a translation, and the two lists are each sorted for their
 * own language, so the same term sits at different positions in `fr` and in `en`. Naming
 * both wordings also makes the pair its own integrity anchor: retitling a term on one
 * side alone fails the test instead of silently emptying a card in one language.
 *
 * The order inside a group is the order a reader meets the ideas, not the alphabet: the
 * wrapper before the tax on it, the loan before the rate that prices it.
 */
export type TermPair = [fr: string, en: string];

/** The vocabulary of each concept card, keyed by its index in `learn.concepts.list`. */
export const CONCEPT_VOCABULARY: TermPair[][] = [
  // 0. Les intérêts composés / Compound interest
  [['Intérêts composés', 'Compound interest']],
  // 1. Le poids des frais dans le temps / The weight of fees over time
  [
    ['TER / frais courants', 'TER / ongoing charge'],
    ["Droits d'entrée", 'Entry load'],
  ],
  // 2. La diversification / Diversification
  [
    ['ETF', 'ETF'],
    ['Indice pondéré par les capitalisations', 'Market-cap weighted index'],
  ],
  // 3. L'inflation / Inflation
  [['Rendement réel', 'Real return']],
  // 4. Les enveloppes fiscales / Tax wrappers
  [
    ['PEA', 'PEA'],
    ['PER', 'PER'],
    ['CTO', 'Brokerage account (CTO)'],
    ['Assurance-vie', 'Life insurance'],
    ['Fonds euro / UC', 'Euro fund / unit-linked'],
    ['Livret réglementé', 'Regulated passbook account'],
    ['Rachat (assurance vie)', 'Surrender (life insurance withdrawal)'],
  ],
  // 5. L'épargne de précaution / Emergency fund
  [
    ['Réserve de précaution', 'Precautionary reserve'],
    ['Garantie des dépôts', 'Deposit guarantee'],
    ['Risque de contrepartie', 'Counterparty risk'],
  ],
  // 6. Horizon et risque / Horizon and risk
  [
    ['Volatilité', 'Volatility'],
    ['Drawdown', 'Drawdown'],
    ['Prime de risque', 'Risk premium'],
  ],
  // 7. Investir régulièrement (DCA) / Invest regularly (DCA)
  [
    ['DCA (investissement régulier)', 'DCA (regular investing)'],
    ['Lump sum', 'Lump sum'],
  ],
  // 8. Le rééquilibrage / Rebalancing
  [['Rééquilibrage', 'Rebalancing']],
  // 9. La flat tax (PFU) / The flat tax
  [
    ['PFU / flat tax', 'Flat tax'],
    ['Prélèvements sociaux', 'Social levies'],
  ],
  // 10. La règle des 4 % / The 4 % rule
  [
    ['FIRE', 'FIRE'],
    ['Taux de retrait', 'Withdrawal rate'],
    ['Risque de séquence', 'Sequence risk'],
  ],
  // 11. Les marchés et les taux / Markets and interest rates
  [
    ['Obligation', 'Bond'],
    ['Duration', 'Duration'],
    ['Courbe des taux', 'Yield curve'],
    ['Taux directeur', 'Policy rate'],
    ['Taux sans risque', 'Risk-free rate'],
    ['Dividende', 'Dividend'],
  ],
  // 12. Mesurer un placement / Measuring a holding
  [
    ['TRI (taux de rendement interne)', 'IRR (internal rate of return)'],
    ['TTWR (rendement pondéré par le temps)', 'TWR (time-weighted return)'],
    ['PRU', 'Average cost'],
    ['Valeur liquidative', 'Net asset value'],
    ['Écart de suivi', 'Tracking difference'],
    ['Dividendes réinvestis', 'Total return'],
  ],
  // 13. L'immobilier et le crédit / Property and credit
  [
    ['Droits de mutation', 'Transfer duty'],
    ['Taux annuel effectif global (TAEG)', 'Annual percentage rate (APR)'],
    ["Taux d'effort", 'Effort ratio (debt to income)'],
    ['Effet de levier', 'Leverage'],
    ['Micro-BIC (location meublée)', 'Micro-BIC (furnished lettings)'],
    ['Revenus fonciers (micro-foncier)', 'Revenus fonciers (unfurnished rental income)'],
    ['SCPI', 'SCPI'],
    ['Abattement pour durée de détention', 'Holding period allowance'],
    ['Impôt sur la fortune immobilière (IFI)', 'Real estate wealth tax (IFI)'],
  ],
  // 14. Le foyer, l'impôt et la transmission / The household, tax and passing it on
  [
    ['Quotient familial', 'Quotient familial (family quotient)'],
    ["Taux marginal d'imposition", 'Marginal tax rate'],
    ['Revenu fiscal de référence (RFR)', 'Revenu fiscal de référence (reference taxable income)'],
    ['Fait générateur', 'Taxable event'],
    ['Plus-value latente / réalisée', 'Unrealized / realized gain'],
    ['Moins-value', 'Capital loss'],
    ['Clause bénéficiaire', 'Beneficiary clause'],
    ['Réserve héréditaire', 'Réserve héréditaire (forced heirship share)'],
    ['Démembrement de propriété', 'Split ownership (usufruit and nue-propriété)'],
  ],
  // 15. Les actifs numériques / Digital assets
  [
    ['Registre distribué', 'Distributed ledger'],
    ['Jeton indexé sur une devise', 'Currency pegged token (stablecoin)'],
    ['Phrase de récupération', 'Recovery phrase'],
  ],
];

/** The wording of a pair in the language being read, the way a cross reference reads one. */
const said = (pair: TermPair, lang: string): string => (lang.startsWith('en') ? pair[1] : pair[0]);

/** The terms filed under a concept card, in the language being read, in reading order. */
export function conceptVocabulary(index: number, lang: string): string[] {
  return (CONCEPT_VOCABULARY[index] ?? []).map((pair) => said(pair, lang));
}

/**
 * The card a term is filed under, found by the slug a link carries.
 *
 * Both wordings are tried, because the slug in a link is derived from the term as the
 * reader who copied it saw it: an English reader shares `withdrawal-rate`, and opening
 * that link in French still has to land on the card that holds "Taux de retrait".
 */
export function conceptOfTermSlug(slug: string): number | undefined {
  const at = CONCEPT_VOCABULARY.findIndex((group) =>
    group.some((pair) => termSlug(pair[0]) === slug || termSlug(pair[1]) === slug),
  );
  return at === -1 ? undefined : at;
}
