import type { AssetClass } from '@badlen/shared';

/** One row of GET /accounts, as the accounts table and the add forms read it. */
export interface AccountRow {
  id: string;
  name: string;
  type: string;
  institution: string | null;
  /**
   * What the account is denominated in, and the two identifiers it may carry. The
   * account's own facts, drawn by the Details tab of an account whose value is a stated
   * balance, and stated by nobody on most accounts: both identifiers are optional and an
   * account without them is an ordinary account.
   *
   * The currency is not the currency of `valueEur`. Every total here is in euros and
   * nothing converts, so this says what the reader stated when they opened the account.
   */
  currency: string;
  iban: string | null;
  bic: string | null;
  assetClass: AssetClass;
  valueEur: string;
  gainAbs: string | null;
  gainPct: number | null;
  costBasis: string | null;
  archived: boolean;
  openedAt: string | null;
  openedAtRemovalStrandsProperty: boolean;
  realEstateKind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  /** Oldest price date this account's value rests on (YYYY-MM-DD), null when it
   * holds no priced line. The value shown is only as fresh as this date. */
  priceAsOf: string | null;
  /** The same oldest date per asset kind (`etf`, `fund`, `stock`, `crypto`), so
   * each kind can be held to its own cadence rather than one threshold for all. */
  priceAsOfByKind?: Record<string, string>;
  /** Day the manual balance behind this account's value was stated (YYYY-MM-DD),
   * null when the account carries none. The figure is exactly that old, and no
   * source will ever refresh it. */
  balanceAsOf: string | null;
  /**
   * The cash this envelope holds beside its lines, already counted inside `valueEur`
   * and repeated here under its own name (`hasCashPocket` says which types have one).
   * `"0.00"` on an envelope with nothing in it, null on an account with no pocket at
   * all, where a stated balance is the whole account rather than one part of it.
   */
  cashEur?: string | null;
  /**
   * What the reader says they have paid into this envelope, and the day they said it.
   * Both null until they state one, and both absent on an account whose type carries no
   * ceiling on its payments (`contributionCapEur`).
   *
   * Never `valueEur` and never derived from it. The ceiling of a PEA is on the
   * versements, and what the plan is worth says nothing about them: a PEA worth
   * 300 000 EUR may have been paid 40 000. This is the reader's own figure, which is why
   * the screen that draws it says so and offers no computed one.
   */
  contributionsEur?: string | null;
  contributionsStatedAt?: string | null;
  /**
   * What the reader says this account's gains are taxed at, when the ordinary case is not
   * theirs: the social levies, the income tax owed before this envelope's threshold, and
   * the income tax left once it is behind. Percentages, and null on each one they have
   * left alone.
   *
   * Null is "the ordinary case" and never a rate of zero. What applies is `taxRatesFor` in
   * `@badlen/shared`, which lays these three over the defaults of the type -- one table,
   * read by the estimate on this screen and by the sentence the advice engine composes, so
   * the two can never quote different figures.
   */
  taxSocialPct?: string | null;
  taxIncomePct?: string | null;
  taxMaturedIncomePct?: string | null;
  /** Lines with no known price: they weigh zero in `valueEur`, which therefore
   * understates the account by an unknown amount. */
  unpricedHoldings: number;
  /** Lines valued from a known price. */
  pricedHoldings: number;
  /** Currencies, other than the euro, that some of the unpriced lines are quoted
   * in. Those lines have a stored price nothing here can convert. */
  foreignCurrency?: string[];
}

/**
 * The form that adds a line to an account, keyed by account type.
 *
 * The keys are also the answer to a second question the app asks in several places:
 * which accounts hold lines at all. The two are the same fact rather than two lists
 * that could drift, which is why `holdsLines` below reads this map instead of naming
 * four types again. The values are the French segments of /ajouter/:kind: user-visible
 * URL, and they stay French like every other path in this app.
 */
export const LINE_FORM: Record<string, string> = {
  pea: 'titres',
  av: 'titres',
  cto: 'titres',
  crypto_wallet: 'crypto',
};

/**
 * Whether this account's value comes from the lines held inside it, rather than from a
 * balance somebody stated.
 *
 * A PEA, an assurance vie, a CTO and a crypto wallet hold lines; a current account, a
 * livret, a property, a loan carry one figure and its history. The valuation route adds
 * both when both are there, so this is about where an account's value normally comes
 * from and not about what it is forbidden to carry.
 */
export function holdsLines(type: string): boolean {
  return type in LINE_FORM;
}
