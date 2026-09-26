/**
 * Domain enums shared between the API and the web app.
 * Kept framework-agnostic so both Prisma and the frontend can rely on the same source of truth.
 *
 * The human-readable labels live here too, one table per language. Both sides
 * render them (the web in its lists and charts, the API in the sentences it
 * composes), so a single table is the only way to keep them from drifting.
 */
import { ymd } from './day.js';
import { DEFAULT_LOCALE, pick, type Locale, type Localized } from './locale.js';

export const ACCOUNT_TYPES = [
  'checking', // current account
  'savings', // livret (savings account)
  'cto', // ordinary securities account (CTO)
  'pea', // PEA (equity savings plan)
  'av', // assurance-vie (life insurance)
  'crypto_wallet',
  'crowdlending',
  'real_estate', // property valued by its latest manual balance (an asset)
  'loan', // outstanding debt: its manual balance subtracts from net worth (a liability)
  'object', // physical/collectible asset (gold, watches, cards...), valued manually
  'other',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ASSET_KINDS = ['etf', 'fund', 'stock', 'crypto'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export const TRANSACTION_TYPES = [
  'debit',
  'credit',
  'buy',
  'sell',
  'dividend',
  'interest',
  'fee',
  'transfer',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/**
 * How many operations one request for the transaction list brings back.
 *
 * Shared rather than repeated because both ends need the same number for a different
 * reason: the API stops reading at it, and the browser recognises a list that came back
 * exactly this long as a list standing on the cap rather than a list that ended. Without
 * that second reading the page had no way to tell "you own 200 operations" from "you own
 * more than we sent", and it showed the first sentence to a reader in the second
 * situation.
 */
export const TRANSACTIONS_PAGE_SIZE = 200;

/**
 * The most rows one request is ever allowed to return, whatever it asks for.
 *
 * A reader with 5304 operations reads them a page at a time on purpose: the point of the
 * repair was never to remove the bound, it was to stop the bound from being silent and
 * inescapable. This is what a caller naming a larger number gets instead.
 */
export const TRANSACTIONS_MAX_PAGE_SIZE = 1000;

/**
 * How many movements one request for a perimeter's month-by-month list brings back.
 *
 * Smaller than a page of the operations list, and for a different reason: that list is a
 * flat run a reader scrolls down, this one is cut into months a reader reads. Sixty rows
 * is several months on a current account and years of orders on a PEA, which is what a
 * reader opening a compte is looking through. Shared, like the number above, because the
 * API stops reading at it and the browser needs the same figure to offer the rest.
 */
export const MOVEMENTS_PAGE_SIZE = 60;

/** The most movements one request ever brings back, whatever it asks for. */
export const MOVEMENTS_MAX_PAGE_SIZE = 600;

/**
 * How long an operation's note may be.
 *
 * Room for a sentence or three, which is what the field is for: who the dinner was with,
 * which invoice a transfer settles, why an amount looks wrong. Shared so the box on screen
 * and the rule that guards the column agree on the number, rather than the reader
 * discovering it as a refusal after typing.
 */
export const TRANSACTION_NOTE_MAX_LENGTH = 1000;

/**
 * How long a search over the operations may be.
 *
 * A bound rather than free text because the term reaches a `contains` over a column of a
 * table that can hold tens of thousands of rows, and nothing a reader types to find a
 * payment is longer than this. Shared so the box stops accepting at the same number the
 * route refuses at, instead of the reader learning it as a 400 after typing.
 */
export const TRANSACTION_SEARCH_MAX_LENGTH = 120;

/**
 * The plain form of a piece of text, as a search compares it: no case, no accents, and no
 * hyphen or apostrophe holding two words apart.
 *
 * `"Café"`, `"CAFE"` and `"café"` all come out `cafe`, so a reader who types no accents
 * finds the row anyway. That is the whole point on a French statement, where the labels
 * are full of accented words and nobody reaches for the dead keys to look one up.
 *
 * Four steps and nothing clever. NFD splits an accented letter into the letter and its
 * mark, `\p{M}` drops every mark that split off, and the rest is lowercased. The three
 * lowercase ligatures are then spelled out, because `œ` does not decompose and a reader
 * looking for `Au Cœur du Pain` types `coeur`.
 *
 * The fourth step turns the hyphen and the two apostrophes into a space, and it is a
 * space rather than nothing on purpose: `assurance-vie` has to be found by someone typing
 * `assurance vie`, which is how the word is said, and dropping the hyphen instead would
 * store `assurancevie` and answer that reader nothing. A separator nobody hears is not
 * part of what was typed, and a reader looking up `PRLV ASSURANCE-VIE` should not have to
 * guess which of the two spellings their bank chose.
 *
 * That last step is a per-character map over the output of the first three, which is what
 * makes it cheap to retrofit: a row folded under an older set of rules is brought level by
 * applying the same map to the stored value. It is also why the step stays last. Move it
 * earlier and the stored column can no longer be repaired without recomputing it from
 * `label` and `note`.
 *
 * Deliberately NOT the database's job. Postgres folds accents with the `unaccent`
 * extension, and `CREATE EXTENSION` needs superuser: a self-hosted Badlen on a managed
 * instance, or on a role that is not superuser, cannot install it, so a search built on
 * it would work here and answer nothing there. Owning the fold in code costs a stored
 * column and works on any Postgres.
 *
 * Both sides of the comparison have to pass through here, and one function is how they
 * are kept from disagreeing: the write path folds what it stores (see
 * `transactionSearchText`), the query path folds what the reader typed, and a change to
 * either is a change to both. It is also what the Learn area searches its own vocabulary
 * with, so a term is looked up by the same rules an operation is. Changing this function
 * without a migration leaves every already-folded row answering to the old rules:
 * `search-fold.live.test.ts` is what says so out loud. Not to be confused with
 * `normalizeLabel` in the API, which folds to UPPERCASE for a different job: matching
 * categorization rules.
 */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/[-'’]/g, ' ');
}

/**
 * Everything searchable about an operation, folded, as its `searchText` column holds it.
 *
 * The bank's label and the reader's own note, because both are searched: the note exists
 * so an operation can be found again months later, and a search ignoring it would miss
 * the one column written for being searched.
 *
 * Joined by a newline rather than a space, so the two texts stay two: a space would let a
 * term straddle the join and match a phrase that appears on neither, and a newline is
 * something no reader types into a search box.
 */
export function transactionSearchText(label: string, note?: string | null): string {
  const folded = [foldForSearch(label)];
  if (note) folded.push(foldForSearch(note));
  return folded.join('\n');
}

/**
 * The two ways money moves on a statement, as the transaction list filters on them.
 *
 * Read off the sign of the amount and nothing else: `in` is a credit, `out` is a debit.
 * The `type` column is not what answers this question, because most imported rows carry
 * no type at all, and an operation of exactly zero is neither and appears under neither.
 */
export const TRANSACTION_DIRECTIONS = ['in', 'out'] as const;
export type TransactionDirection = (typeof TRANSACTION_DIRECTIONS)[number];

/**
 * Buckets used for the allocation pie chart.
 *
 * `bonds` is the class of money lent at interest, not the class of listed bonds alone:
 * crowdlending files here, because what a crowdlending line risks is a borrower
 * defaulting, which is a bond's risk and not a property market's. It used to file under
 * `real_estate`, and the two views of the same money then said different things -- the
 * category ring already drew it in the bonds hue.
 */
export const ASSET_CLASSES = [
  'cash',
  'bonds',
  'equities',
  'crypto',
  'real_estate',
  'collectible',
  'other',
] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];

/** Asset class labels, as a list item or a chart legend would show them. */
const ASSET_CLASS_LABELS: Localized<Record<AssetClass, string>> = {
  fr: {
    cash: 'Liquidités',
    bonds: 'Obligations',
    equities: 'Actions / ETF',
    crypto: 'Crypto',
    real_estate: 'Immobilier',
    collectible: 'Objets & collections',
    other: 'Autre',
  },
  en: {
    cash: 'Cash',
    bonds: 'Bonds',
    equities: 'Equities / ETFs',
    crypto: 'Crypto',
    real_estate: 'Real estate',
    collectible: 'Objects & collections',
    other: 'Other',
  },
};

/** An asset class as a sentence subject, with the number the verb must agree with. */
export type AssetClassSubject = { text: string; plural: boolean };

/**
 * The same classes as they read inside a sentence. French needs the article
 * ("les liquidités dominent"), English does not, which is exactly why this cannot
 * be built by concatenation.
 *
 * `plural` travels with the words because the verb that follows has to agree with
 * them, and the number is not the same in the two languages: "Les liquidités pèsent"
 * against "Cash weighs". A caller that writes a sentence around one of these reads it
 * through `assetClassSubject` and conjugates.
 */
const ASSET_CLASS_PHRASES: Localized<Record<AssetClass, AssetClassSubject>> = {
  fr: {
    cash: { text: 'Les liquidités', plural: true },
    bonds: { text: 'Les obligations', plural: true },
    equities: { text: 'Les actions / ETF', plural: true },
    crypto: { text: 'La crypto', plural: false },
    real_estate: { text: "L'immobilier", plural: false },
    collectible: { text: 'Les objets & collections', plural: true },
    other: { text: 'La catégorie « autre »', plural: false },
  },
  en: {
    cash: { text: 'Cash', plural: false },
    bonds: { text: 'Bonds', plural: true },
    equities: { text: 'Equities and ETFs', plural: true },
    crypto: { text: 'Crypto', plural: false },
    real_estate: { text: 'Real estate', plural: false },
    collectible: { text: 'Objects and collections', plural: true },
    other: { text: 'The "other" category', plural: false },
  },
};

export function assetClassLabel(c: AssetClass | string, locale: Locale = DEFAULT_LOCALE): string {
  return pick(ASSET_CLASS_LABELS, locale)[c as AssetClass] ?? c;
}

/** Sentence form with the grammatical number of the words it carries. */
export function assetClassSubject(
  c: AssetClass | string,
  locale: Locale = DEFAULT_LOCALE,
): AssetClassSubject {
  return pick(ASSET_CLASS_PHRASES, locale)[c as AssetClass] ?? { text: c, plural: false };
}

/** Sentence form, for text the API composes. */
export function assetClassPhrase(c: AssetClass | string, locale: Locale = DEFAULT_LOCALE): string {
  return assetClassSubject(c, locale).text;
}

/** Default asset class for a whole account, used when it holds no line-item positions. */
// Accepts the raw string stored by Prisma; unknown values map to 'other'.
export function accountAssetClass(type: AccountType): AssetClass;
export function accountAssetClass(type: string): AssetClass;
export function accountAssetClass(type: string): AssetClass {
  switch (type) {
    case 'checking':
    case 'savings':
      return 'cash';
    case 'cto':
    case 'pea':
    case 'av':
      return 'equities';
    case 'crypto_wallet':
      return 'crypto';
    case 'crowdlending':
      // Lent at interest, so its risk is a borrower's, not a property market's.
      return 'bonds';
    case 'real_estate':
      return 'real_estate';
    case 'object':
      return 'collectible';
    case 'loan': // a debt has no asset class; it is excluded from the allocation
    case 'other':
      return 'other';
    default:
      return 'other';
  }
}

/** Account types whose balance is a debt: it subtracts from net worth instead of adding to it. */
export function isLiabilityAccount(type: string): boolean {
  return type === 'loan';
}

/**
 * The table the two groupings are both built out of: one category per account type.
 *
 * Deliberately not exported, and that is the whole of what this comment is for. It answers
 * from the type alone, which makes it a third thing a reader can reach for beside the two
 * named answers below -- `accountCategoryOf` for the accounts somebody holds today,
 * `storedCategoryOf` for the grouping a stored history was already written under. Both of
 * those say in their name which question they answer; a table indexed by a type says
 * nothing, so every reader that indexed it was one coin toss away from the defect of
 * 7 September 2026, where a whole net worth was served under the heading of one SCPI.
 *
 * Whoever needs "which category is this account in" calls one of the two functions. Whoever
 * needs the list of categories reads `ACCOUNT_CATEGORIES` or `STORED_CATEGORIES`, both
 * derived from those same two functions. Nothing needs this table itself, and exporting it
 * again would put the third answer back on the table.
 */
// Exhaustive over AccountType, but also indexable by the raw string Prisma stores.
const ACCOUNT_CATEGORY: Record<AccountType, string> & Record<string, string> = {
  checking: 'courant',
  savings: 'livret',
  cto: 'investissement',
  pea: 'investissement',
  av: 'investissement',
  crypto_wallet: 'crypto',
  crowdlending: 'crowdlending',
  real_estate: 'immobilier',
  loan: 'passif',
  object: 'objets',
  other: 'autre',
};

/**
 * The category one account is filed under, when its kind is known as well as its type.
 *
 * `ACCOUNT_CATEGORY` answers from the type alone, and one type covers two very different
 * things: a `real_estate` account is a set of walls or a share of paper real estate, and
 * `realEstateKind` is what already tells the six sorts of property apart. A thousand euros
 * of SCPI sat in a category of houses and was counted with them, on a screen whose whole
 * job is to say what the reader owns.
 *
 * So this is the answer for anything grouping the accounts a reader holds **today**: the
 * wealth screen's own list, and the allocation ring beside it, which are on one screen and
 * must not answer differently.
 *
 * What it is deliberately NOT used for is the stored history. A snapshot's `byCat` was
 * written under the old grouping and cannot be rewritten -- the points are what they were
 * on the day -- so filing paper apart there would draw a band appearing on the day of a
 * deployment rather than on the day of a purchase, which is a worse claim than a grouping
 * that is merely broad. `WEALTH_CATEGORIES` in the API therefore stays as it is, and the
 * net-worth stack keeps counting these shares with the walls.
 *
 * Which categories this can answer is `ACCOUNT_CATEGORIES` below, derived from it rather
 * than listed again: it is what a route validating a requested category has to validate
 * against, and validating against the coarse table instead is what served a reader their
 * whole wealth under the heading of their SCPI.
 */
export function accountCategoryOf(account: {
  type: string;
  realEstateKind?: string | null;
}): string {
  if (account.type === 'real_estate' && account.realEstateKind === 'scpi') return 'papier';
  return ACCOUNT_CATEGORY[account.type] ?? 'autre';
}

/**
 * Whether a category holds debts rather than things the reader owns.
 *
 * Derived from the mapping above by asking `isLiabilityAccount` of every type filed
 * under the category, rather than by naming `passif`: a second debt type added to
 * ACCOUNT_CATEGORY joins this answer the moment it is mapped, and a debt type filed
 * alongside assets makes the category read as an asset one, which is what it would
 * then be. A screen that lists what is owned uses this to leave those categories out
 * of that list instead of adding a debt to a total of assets.
 */
export function isLiabilityCategory(key: string): boolean {
  const types = Object.keys(ACCOUNT_CATEGORY).filter((t) => ACCOUNT_CATEGORY[t] === key);
  return types.length > 0 && types.every(isLiabilityAccount);
}

/**
 * The account types whose money in and money out this application knows the date of.
 *
 * This is the question a return has to answer before it can be stated at all. A value
 * that rises by a thousand euros has either gained a thousand or been paid a thousand,
 * and the only record in this product that tells the two apart is the dated lot: a buy
 * or a sell, on a day, on a security held inside an account. `computeWindowChange` in
 * perf.ts takes exactly those as its flows and weights them by the share of the period
 * they were there for; with none handed in it degrades to the raw difference between
 * two values, which is the one thing a performance must never be.
 *
 * The four named are the types whose value comes from the lines they hold, which is
 * where a lot can exist: a PEA, a life-insurance contract, a securities account and a
 * crypto wallet. The other seven carry a balance somebody typed. Typing 8 000 where
 * 7 500 stood records neither a deposit nor a month of interest, and nothing else on
 * those accounts records it either, so their return is not something this product is
 * in a position to state. Saying so is the honest answer; dividing the difference by
 * the opening balance would be a figure, and a false one.
 *
 * Named rather than derived, like OPENING_DATE_ACCOUNT_TYPES below: a type added to
 * ACCOUNT_TYPES is out of this answer until somebody points at what records its flows.
 *
 * `BALANCE_CHANGE_KINDS` below is the beginning of an answer for the other seven and
 * deliberately not the whole one. A reader can now say of one step between two typed
 * balances that it was interest rather than a deposit, and that is a record where there
 * was none. It does not put those types in this list: a return needs every flow of the
 * period dated, one unqualified step leaves the period's flows unknown, and a list that
 * said otherwise would state a performance out of a partial record. Whoever moves a
 * type into this list has to answer for the steps nobody named.
 */
export const DATED_FLOW_ACCOUNT_TYPES = ['pea', 'av', 'cto', 'crypto_wallet'] as const;

/** Whether this account type's deposits and withdrawals are dated. See the list above. */
export function recordsDatedFlows(type: string): boolean {
  return (DATED_FLOW_ACCOUNT_TYPES as readonly string[]).includes(type);
}

/**
 * What a reader can say the step between two typed balances was.
 *
 * Two answers and not four, because there is one question: did the account produce this,
 * or did somebody move the money. The words on screen follow the direction of the step,
 * so `earnings` reads as interest when the balance rose and as fees when it fell, and
 * `transfer` reads as a deposit or as a withdrawal the same way. Storing the direction
 * again would be storing the sign of a figure that is already signed.
 *
 * Absent -- no row, no value -- is the third state and the one every step starts in. It
 * means nobody has said, and it is what the surface draws as a plain variation: the
 * application cannot tell interest from a transfer on its own, and a default of either
 * would be a guess printed as a fact.
 */
export const BALANCE_CHANGE_KINDS = ['earnings', 'transfer'] as const;

/** What a reader said one step between two typed balances was. */
export type BalanceChangeKind = (typeof BALANCE_CHANGE_KINDS)[number];

/**
 * The same question of a whole category, which it answers yes to only when every type
 * filed under it does.
 *
 * Not "at least one": a category is read as one pot, so a single account whose deposits
 * go unrecorded pollutes the whole. Were `livret` and `pea` ever grouped together, the
 * pot's rise would be a real market gain plus an unknown amount of savings, and a
 * return computed over it would credit the market with the savings. All-or-nothing is
 * what keeps the figure meaning what its label says, and it is the same shape as
 * `isLiabilityCategory` above for the same reason.
 */
export function categoryRecordsDatedFlows(key: string): boolean {
  const types = Object.keys(ACCOUNT_CATEGORY).filter((t) => ACCOUNT_CATEGORY[t] === key);
  return types.length > 0 && types.every(recordsDatedFlows);
}

const CATEGORY_LABELS: Localized<Record<string, string>> = {
  fr: {
    courant: 'Comptes courants',
    livret: 'Livrets',
    investissement: 'Actions & Fonds',
    crypto: 'Crypto',
    crowdlending: 'Crowdlending',
    immobilier: 'Immobilier',
    papier: 'Pierre-papier',
    passif: 'Prêts / passifs',
    objets: 'Objets & collections',
    autre: 'Autre',
  },
  en: {
    courant: 'Current accounts',
    livret: 'Savings accounts',
    investissement: 'Stocks & funds',
    crypto: 'Crypto',
    crowdlending: 'Crowdlending',
    immobilier: 'Real estate',
    papier: 'Paper real estate',
    passif: 'Loans / liabilities',
    objets: 'Objects & collections',
    autre: 'Other',
  },
};

export function categoryLabel(key: string, locale: Locale = DEFAULT_LOCALE): string {
  return pick(CATEGORY_LABELS, locale)[key] ?? key;
}

/**
 * Account type labels. French keeps the local product names (PEA, assurance-vie,
 * livret) in English too: they are the names of French wrappers, and translating
 * them would name a product that does not exist.
 */
const ACCOUNT_TYPE_LABELS: Localized<Record<string, string>> = {
  fr: {
    checking: 'Compte courant',
    savings: 'Livret',
    cto: 'CTO',
    pea: 'PEA',
    av: 'Assurance-vie',
    crypto_wallet: 'Portefeuille crypto',
    crowdlending: 'Crowdlending',
    real_estate: 'Immobilier',
    loan: 'Prêt / passif',
    object: 'Objet / collection',
    other: 'Autre',
  },
  en: {
    checking: 'Current account',
    savings: 'Savings account',
    cto: 'Securities account',
    pea: 'PEA',
    av: 'Life insurance',
    crypto_wallet: 'Crypto wallet',
    crowdlending: 'Crowdlending',
    real_estate: 'Real estate',
    loan: 'Loan / liability',
    object: 'Object / collection',
    other: 'Other',
  },
};

export function accountTypeLabel(type: string, locale: Locale = DEFAULT_LOCALE): string {
  return pick(ACCOUNT_TYPE_LABELS, locale)[type] ?? type;
}

/** Asset class for an individual position, derived from the asset kind. */
// Accepts the raw string stored by Prisma; unknown values map to 'other'.
export function assetKindClass(kind: AssetKind): AssetClass;
export function assetKindClass(kind: string): AssetClass;
export function assetKindClass(kind: string): AssetClass {
  switch (kind) {
    case 'etf':
    case 'fund':
    case 'stock':
      return 'equities';
    case 'crypto':
      return 'crypto';
    default:
      return 'other';
  }
}

/* -------------------------------------------------------------------------- */
/* Goals and the safety cushion                                               */
/* -------------------------------------------------------------------------- */

/** How often a reader puts money aside toward a goal, when they say. */
export const CONTRIBUTION_FREQUENCIES = ['week', 'month', 'quarter', 'year'] as const;
export type ContributionFrequency = (typeof CONTRIBUTION_FREQUENCIES)[number];

/** How many of those contributions land in a year, for a projection that adds them up. */
const PER_YEAR: Record<ContributionFrequency, number> = {
  week: 52,
  month: 12,
  quarter: 4,
  year: 1,
};

/**
 * What one contribution is worth per month, as a multiplier on its amount.
 *
 * A weekly effort is not four monthly quarters of itself: fifty-two weeks over twelve
 * months is 4.333…, and rounding it to four loses a fortnight a year on the date a
 * projection announces. Kept as the ratio and applied in Decimal by the caller.
 */
export function contributionsPerMonth(frequency: ContributionFrequency): number {
  return PER_YEAR[frequency] / 12;
}

/**
 * How a reserve of `months` of expenses reads: exposed, serene, or more than it needs.
 *
 * One question -- "is this reserve too small, right, or too big" -- was answered in two
 * places with two different sets of bounds. The goals page read `< 3` exposed and `> 9`
 * ample; the advice page read `< 3` a warning and `> 18` an observation. The floor
 * matched by coincidence and nothing held it there, and the two verdicts sit in front of
 * the same reader: red on /objectifs and a warning on /conseils, each with its own copy
 * of the three.
 *
 * The bounds that survived are the sourced ones. The course's own section on the reserve
 * gives three overlapping ranges -- "about 1 to 6 months in a very stable situation, 3 to
 * 9 in an intermediate one, 6 to 12 when income is irregular" -- so three is the floor of
 * being covered rather than the ceiling of being exposed, and nine is the top of that
 * middle range, which is why the "that is a lot" band starts above it. The 18 came from
 * none of the three and cleared the top of the widest.
 *
 * This answers the question a reader asks before they have stated anything of their own:
 * the course's ranges, applied to a number of months. Once they have stated a target,
 * that target is the question instead, and `emergencyFundStatus` below is what answers
 * it. The two scales are not rivals reading one figure -- they are two different
 * questions, and which one is asked depends on whether the reader has spoken.
 *
 * Written as `< 3` and `> 9` rather than as ranges, so a whole 3 and a whole 9 each fall
 * in the band the course puts them in.
 *
 * ## Before moving either bound
 *
 * Moving a threshold invalidates every sentence written around the old one. Where these
 * bounds are read:
 *
 *  - Code calling `cushionBand`: `CushionDialog`, the band message under the slider, and
 *    the advice service when the reader has stated no cushion; see `emergencyFundStatus`
 *    below for the scale used once they have.
 *  - Sentences interpolating these constants in the advice service's `messages.ts`, two
 *    per locale -- "aim for at least X", which names the floor alone and is the subject of
 *    the next section, and "beyond an X to Y month buffer". They follow the numbers, but
 *    not the words *around* the numbers.
 *  - Prose stating a range in words, which does NOT follow and has to be read by a human:
 *    `learn.json` says "keep 3 to 6 months of expenses" in both locales -- a range that
 *    already does not match these bounds.
 *  - And the one that must NOT be kept in step: the reserve section of `course.json`,
 *    "about 1 to 6 months in a very stable situation, 3 to 9 in an intermediate one, 6 to
 *    12 when income is irregular". That paragraph is the source these bounds are taken
 *    from. If it changes, the constants follow it; never the reverse.
 *
 * ## A diagnostic, not a target
 *
 * These two bounds answer "how does this reserve read", never "what should I aim for".
 * They looked interchangeable and are not: the advice sentences once told a reader with a
 * thin reserve to aim for three to nine months, and a reader who took that literally and
 * reached nine and a half was met by the band above, calling the same money an idle
 * surplus to invest. One number cannot be both the goal and the line past which the goal
 * is overshot -- which is also why the band above now reports the fact and proposes
 * nothing.
 *
 * So the one sentence that recommends -- `low` in the advice service -- names
 * `CUSHION_SERENE_FROM` alone, as a floor. What to aim for above that floor is a
 * personal question the product answers elsewhere and better: the course teaches the
 * range in prose, and the goals page derives a target from the reader's own contract,
 * dependants and age. Do not give the recommendation a bound of its own here.
 */
export type CushionBand = 'exposed' | 'serene' | 'ample';

/** The floor of being covered, in months of expenses. See the ranges above. */
export const CUSHION_SERENE_FROM = 3;

/** The top of the course's middle range, in months. Above it the reserve is ample. */
export const CUSHION_SERENE_TO = 9;

/** Which band a number of months of expenses falls in. See the ranges above. */
export function cushionBand(months: number): CushionBand {
  if (months < CUSHION_SERENE_FROM) return 'exposed';
  if (months > CUSHION_SERENE_TO) return 'ample';
  return 'serene';
}

export type EmergencyFundStatus = 'low' | 'ok' | 'good';

/**
 * The share of the target under which a reserve is short rather than nearly there.
 *
 * Not a number about reserves: it is where a progress bar stops reading as progress. The
 * Synthèse tile has drawn the cushion against this since it was built.
 */
export const CUSHION_NEAR_SHARE = 0.6;

/**
 * Where a reserve stands against the months its reader asked for.
 *
 * The other scale, and the one that answers a reader who has stated a target.
 * `cushionBand` places a reserve in the course's fixed 3 to 9; this places it against the
 * figure that reader put on their own slider. Both exist because both are asked: with no
 * cushion stated there is nothing but the course to read a reserve by, and with one, the
 * course is no longer the question. A reader who asks for twelve months and covers ten
 * has not overshot anything, and `cushionBand` called that same money ample.
 *
 * The thresholds are the Synthèse tile's, moved here rather than copied: that tile has
 * judged the cushion this way since it was built, so nothing new is being invented -- it
 * is the reading the cushion card and the advice service were missing. Which is also the
 * rule for changing them: they belong to the three screens together, and the docblock
 * above says what a moved threshold costs.
 *
 * A target of zero is not a target, and this says nothing about one: callers hold a
 * reserve against a figure of at least one month or say nothing at all.
 */
export function emergencyFundStatus(covered: number, targetMonths: number): EmergencyFundStatus {
  if (covered >= targetMonths) return 'good';
  return covered >= targetMonths * CUSHION_NEAR_SHARE ? 'ok' : 'low';
}

/**
 * The two requirements a safety cushion account has to meet: no risk to the capital and
 * money available immediately.
 *
 * A current account and a savings passbook meet both. Everything else fails at least
 * one: a PEA, a CTO or a life-insurance contract can be worth less on the day it is
 * called, crypto more so, and property, crowdlending and objects are not sold in an
 * afternoon. A loan is a debt and funds nothing.
 *
 * Derived from ACCOUNT_TYPES by naming the two that pass rather than the nine that do
 * not, so a type added to the list is excluded until somebody argues it in.
 */
export function isCushionEligibleAccount(type: string): boolean {
  return type === 'checking' || type === 'savings';
}

/**
 * Whether an account can fund a goal at all. Every type but a loan: a goal accepts a
 * PEA, a wallet, crowdlending, a life-insurance contract and a passbook alike, and the
 * one thing that cannot fund anything is a debt, whose balance subtracts.
 */
export function isGoalEligibleAccount(type: string): boolean {
  return !isLiabilityAccount(type);
}

/**
 * Whether this type of account holds cash beside its lines: money paid in and not yet
 * invested, or the proceeds of a sale not yet reinvested.
 *
 * This answers a question one column was silently carrying two answers to. A stated
 * balance on a passbook or a current account IS the account, and nothing else on it is
 * worth anything; a stated balance on a PEA sits BESIDE the securities and is one part
 * of what the account is worth. Both were the same `ManualBalance` row, both were drawn
 * under the same heading, and only the second one is a pocket. This function is that
 * distinction, and nothing here changes what a balance weighs: the valuation has always
 * added it.
 *
 * The three that are in, and why each is in:
 *
 * - `pea`: a PEA is not one account but two, a compte-titres and a compte espèces, and
 *   the law makes the second one the door: every euro paid into a PEA lands there before
 *   it buys anything, and every sale comes back to it.
 * - `cto`: the same pair at the same broker, without the plan wrapped around it.
 * - `crypto_wallet`: the euros waiting on an exchange, between a transfer and a buy or
 *   between a sale and a withdrawal. They cannot be a line: a line here is a coin priced
 *   by a source, and euros are neither. A wallet the reader holds their own keys to
 *   simply leaves the pocket empty, which costs nothing (see below).
 *
 * And the one that looks like it belongs and does not:
 *
 * - `av` is out. An assurance-vie has no compte espèces: money paid in is allocated to
 *   supports the same day, and the support that looks like cash is the fonds en euros,
 *   which is a guaranteed, interest-bearing support. Calling it a pocket would file a
 *   yielding support under a heading that says nothing refreshes it, and would hide it
 *   from the allocation, where it is not cash. It stays what it is: a line, or a stated
 *   balance on an account that also holds lines.
 *
 * Everything else is out because its stated balance is already the whole account:
 * `checking`, `savings`, `crowdlending`, `real_estate`, `object` and `loan` carry one
 * figure and no lines, so there is nothing for a pocket to sit beside. `other` is out
 * for the reason every derived list here leaves it out: nobody can say what it is.
 *
 * Named type by type, like `isCushionEligibleAccount` above, so a type added to
 * ACCOUNT_TYPES has no pocket until somebody argues it one.
 *
 * "Has" is not "must have". A pocket at zero is the ordinary state of a PEA whose owner
 * keeps no cash in it, and the screens draw nothing for it beyond the one place it can
 * be stated from.
 */
export function hasCashPocket(type: string): boolean {
  return type === 'pea' || type === 'cto' || type === 'crypto_wallet';
}

/**
 * The legal ceiling on what may be PAID INTO an envelope of this type, in euros, by the
 * type of account it is. Absent from the table means no ceiling of this kind.
 *
 * The one sentence everything here depends on: **the ceiling is on the payments, not on
 * the value**. A PEA is capped at 150 000 EUR of versements; the capital gains and the
 * dividends reinvested inside it consume none of it, so a PEA worth 300 000 EUR is an
 * ordinary PEA and not a breach of anything. Showing what the account is worth against
 * this number would be a wrong statement about tax law, which is why no screen may take
 * the figure it already has and call it consumption.
 *
 * And what this application knows about the payments: nothing. It stores buy orders and
 * cash-flow operations; neither is a versement. An order paid for with the proceeds of a
 * sale made inside the plan consumes not one cent of the ceiling, and money paid in and
 * left uninvested appears in no order at all. So the amount paid in is a figure the
 * reader states and maintains (`Account.contributionsEur`), and until they state one the
 * screens say they do not know rather than guessing.
 *
 * Only `pea` is in the table, and the two ceilings that are not:
 *
 * - the **PEA-PME** is capped at `PEA_PME_CONTRIBUTION_CAP_EUR` below, shared with the
 *   PEA of the same holder. ACCOUNT_TYPES has no value for it: a reader who holds one
 *   files it under `pea`, and this table would then apply the wrong ceiling to it. The
 *   screen that draws the ceiling names the one it is applying and says the PEA-PME's own
 *   is different, so the reader can see that Badlen is not telling their two plans apart.
 *   Adding the type is what fixes it, and this table is where that ceiling then goes;
 * - the **PEA jeunes** is capped at 20 000 EUR while the holder is attached to their
 *   parents' tax household, which is a fact about a person and a year rather than about
 *   an account, and nothing in this build carries it.
 *
 * `av`, `cto` and the rest are out because they have no such ceiling at all: a
 * life-insurance contract and a securities account take what the reader pays into them.
 * A `savings` livret does have one, per product rather than per type -- 22 950 EUR on a
 * livret A, 12 000 on an LDDS -- and one `savings` row cannot say which product it is,
 * so the type answers nothing and stays out.
 *
 * What a gain is taxed at, which is the other half of the French treatment of an
 * envelope, is `tax.ts`. Nothing about a rate belongs here.
 */
export const CONTRIBUTION_CAP_EUR: Partial<Record<AccountType, number>> = { pea: 150_000 };

/**
 * The ceiling of a PEA-PME, which no account in this build is filed under.
 *
 * Out of the table above on purpose -- a reader who holds one files it as a `pea`, and a
 * table entry would apply this ceiling to their ordinary PEA -- and exported all the same,
 * because the screen that draws the PEA's ceiling says in one sentence that the PEA-PME's
 * is different and Badlen does not tell the two apart. That sentence used to spell the
 * figure out in both locale files; it reads it from here now, so the day the type is added
 * the sentence and the table cannot end up quoting two different numbers.
 */
export const PEA_PME_CONTRIBUTION_CAP_EUR = 225_000;

/**
 * The ceiling on payments into this type of account, or null where there is none. See
 * the table above for what the number means, and above all for what it does not.
 */
export function contributionCapEur(type: string): number | null {
  return CONTRIBUTION_CAP_EUR[type as AccountType] ?? null;
}

/**
 * The account types whose opening date the application actually reads.
 *
 * `openedAt` is a column on every account, and the criterion that asks the reader to
 * fill it names three of the eleven types: the ones where the answer changes something
 * computed.
 *
 * - `pea`: the day the count to its tax threshold starts, after which a withdrawal stops
 *   costing income tax. How long that count is, and what is owed on either side of it,
 *   is `taxMaturityYears` and `defaultTaxRates` in `tax.ts` -- the one place the figures
 *   are written -- read by `RecommendationsService.tax` and by the account screen's
 *   fiscal estimate.
 * - `av`: the same switch at its own threshold, with its own rates, from the same table.
 * - `loan`: the first instalment, from which the amortization schedule is walked
 *   (`RealEstateService.amortize`). Without it there is no schedule at all: no payoff
 *   date, no principal/interest split, and the equity on the property it funds is
 *   computed as if the debt were already repaid.
 *
 * The other eight are deliberately out, including the two where the column does carry a
 * real-world meaning and nothing computes with it. Walls are dated in the property
 * dialog, beside the fields their date is read with. Paper real estate and an object are
 * dated at creation and corrected afterwards on the account's Réglages tab, through the
 * opening-date card that also serves the three above -- the property dialog is never
 * reopened for a SCPI, which has left that page. Asking a reader for the day a crypto
 * wallet or a passbook was opened is asking a question this application has no use for,
 * and one they may have no way to answer.
 *
 * Derived from ACCOUNT_TYPES by naming the three that are in, so a type added to the
 * list is left out until somebody points at the code that reads its date.
 */
export const OPENING_DATE_ACCOUNT_TYPES = ['pea', 'av', 'loan'] as const;

/** Whether this account's opening date drives anything. See the list above. */
export function isOpeningDateMeaningful(type: string): boolean {
  return (OPENING_DATE_ACCOUNT_TYPES as readonly string[]).includes(type);
}

/**
 * The word this account's `openedAt` goes by, wherever it is asked for.
 *
 * One column, more than one name in the product: an envelope is opened, an object is
 * bought, a property is acquired. The reader who typed a purchase date when creating a
 * gold coin has to meet that same word when they come to correct it -- a date offered
 * back under a name they do not recognise is a date they cannot be sure they are
 * correcting, and correcting it is the whole reason that screen exists.
 *
 * Here rather than in any of the screens, because a list of words copied into one of
 * them is a list that disagrees with the others at the next rename. Every screen that
 * asks for this date reads its word from this one answer -- the form that first asks
 * for it, and the card that corrects it -- so renaming it is one edit in one place.
 *
 * A type absent from the table has no word of its own and is opened, which is what most
 * accounts are and what a type added tomorrow gets until somebody names it otherwise.
 */
export type OpeningDateWord = 'opening' | 'purchase' | 'acquisition' | 'start';

/**
 * What this date means for a type: its word, and whether a day ahead is one of its days.
 *
 * Two questions in one table on purpose. They have the same answer shape -- a property of
 * what the date IS for this kind of account -- and splitting them into two tables is how
 * a type ends up named in one and forgotten in the other. A type added tomorrow inherits
 * both answers at once, or neither.
 *
 * `futureIsReal` is false almost everywhere and right there: nothing is opened tomorrow,
 * nothing is bought tomorrow, nothing is acquired tomorrow, so a day ahead is a typo and
 * the maturity computed from it recedes instead of arriving. A loan is the exception and
 * not an edge case: a mortgage signed today whose first instalment falls next month is
 * the ordinary way one starts, and the amortization already computes it correctly --
 * `monthsElapsed` clamps to zero and the outstanding balance is the whole principal.
 */
interface OpeningDateMeaning {
  word: OpeningDateWord;
  futureIsReal: boolean;
}

const OPENING_DATE_MEANING_BY_TYPE: Partial<Record<AccountType, OpeningDateMeaning>> = {
  object: { word: 'purchase', futureIsReal: false },
  real_estate: { word: 'acquisition', futureIsReal: false },
  loan: { word: 'start', futureIsReal: true },
};

const OPENED_BY_DEFAULT: OpeningDateMeaning = { word: 'opening', futureIsReal: false };

function openingDateMeaning(type: string): OpeningDateMeaning {
  return OPENING_DATE_MEANING_BY_TYPE[type as AccountType] ?? OPENED_BY_DEFAULT;
}

/** The word this account's opening date goes by. See the table above. */
export function openingDateWord(type: string): OpeningDateWord {
  return openingDateMeaning(type).word;
}

/** Whether a day ahead is a real answer for this account's date. See the table above. */
export function openingDateAllowsFuture(type: string): boolean {
  return openingDateMeaning(type).futureIsReal;
}

/**
 * Whether `YYYY-MM-DD` names a day of the calendar, and not merely a string shaped
 * like one.
 *
 * Beside the rule above, because the two travel together: every door that writes this
 * column asks both questions, and a shape check is not one of them. `new Date('2026-02-29')`
 * is not an invalid date -- 2026 is not a leap year, so it rolls forward to the first of
 * March -- which is how a reader's 29/02 became a schedule starting a month later than
 * they typed, with no error. `@Matches` on the shape cannot tell the two apart either;
 * only the round trip through `Date` can, so that is the check, in the one place both the
 * route and the screens read it from.
 */
export function isRealDay(iso: string): boolean {
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && ymd(parsed) === iso;
}

/**
 * What a `real_estate` account can be filed under (`Account.realEstateKind`).
 *
 * Stored values rather than identifiers -- they are the strings in the column -- and the
 * six the kind selector of the property dialog offers. `''` beside them means "not
 * stated", which is what the dialog's first option writes and what the API reads as an
 * instruction to clear the column.
 *
 * Here rather than beside either reader, because both had it and only one of them
 * enforced it. The interface offered these six; the API validated
 * `@IsString @MaxLength(40)`, so `PATCH /accounts/:id` accepted `chateau-fort` with a
 * 200 and the property card then drew the literal string `kind.chateau-fort`: the
 * translation lookup has no fallback language and no default value, so an unknown value
 * renders as its own key. The value could only come from the reader themselves, which
 * makes it a self-inflicted display defect rather than a breach -- and a defect the
 * server was in a position to refuse.
 *
 * Each value has a `realEstate.kind.<value>` entry in both locale files. Adding one here
 * without adding those two is how the card goes back to showing a key.
 */
export const REAL_ESTATE_KINDS = [
  'residence_principale',
  'residence_secondaire',
  'locatif',
  'lmnp',
  'scpi',
  'autre',
] as const;

/** What a property is filed under. See the list above. */
export type RealEstateKind = (typeof REAL_ESTATE_KINDS)[number];

/**
 * The order every surface lists the categories in, commonest holding first.
 *
 * The rank is a reader's and not this application's: nearly everyone holds a current
 * account and a livret, the ones who invest do it through a PEA, an assurance-vie or a
 * CTO, most French households own their walls, and each of the four below that is held by
 * fewer readers than the one above. `passif` and `autre` close it for a different reason
 * than rarity: a debt is not something owned, and `autre` is the bucket.
 *
 * A list and not a sort on the labels, which would put Autre second and Crowdlending
 * third in French and somewhere else in English: what the reader meets first has to be
 * what they are likeliest to hold, in either language.
 *
 * It decides where a category is shown and never whether: one missing from here still
 * appears, last. `domain.test.ts` refuses a category nobody has placed, so the day an
 * eleventh is filed the question of where it belongs is asked once, here.
 */
const CATEGORY_ORDER = [
  'courant',
  'livret',
  'investissement',
  'immobilier',
  'crypto',
  'papier',
  'crowdlending',
  'objets',
  'passif',
  'autre',
];

/** Two categories in the order above, for a caller ordering the subset it holds. */
export function compareCategories(a: string, b: string): number {
  return categoryRank(a) - categoryRank(b);
}

function categoryRank(key: string): number {
  const at = CATEGORY_ORDER.indexOf(key);
  return at === -1 ? CATEGORY_ORDER.length : at;
}

/**
 * Every category this application files an account under, and therefore every category a
 * request may name.
 *
 * Derived by asking `accountCategoryOf` -- the finer of the two answers -- of every
 * account shape the domain allows, and that derivation is the whole of the point. The
 * coarse table answers from the type alone, so `papier` is not among its values: a route
 * that validated a requested category against it and fell back to "everything" served the
 * reader their entire net worth under the heading of their SCPI, on the one screen whose
 * job is to say what that one category is worth. Refining `accountCategoryOf` tomorrow --
 * another `realEstateKind` told apart, another account type -- adds the category here on
 * the same edit, so there is no second list to remember and no category that can be both
 * displayed and unknown.
 *
 * It is not the grouping the stored net-worth history is written under, and it must not be
 * used as one: see `accountCategoryOf` for why those points cannot be re-split.
 *
 * Here rather than beside that function because the derivation needs `REAL_ESTATE_KINDS`,
 * which is declared above it.
 *
 * In `CATEGORY_ORDER`, so reading this list in order is reading the order the reader is
 * shown. Which ones there are stays derived; only where each one sits is decided.
 */
export const ACCOUNT_CATEGORIES: readonly string[] = (() => {
  const kinds: (string | null)[] = [null, ...REAL_ESTATE_KINDS];
  const seen = new Set<string>();
  for (const type of ACCOUNT_TYPES) {
    for (const realEstateKind of kinds) seen.add(accountCategoryOf({ type, realEstateKind }));
  }
  return [...seen].sort(compareCategories);
})();

/** Whether a string names one of the categories above. See the list for why it is derived. */
export function isAccountCategory(key: string): boolean {
  return ACCOUNT_CATEGORIES.includes(key);
}

/**
 * The category the stored net-worth history files an account under: its type alone.
 *
 * The coarse of the two answers, and the one `SnapshotsService` writes every point's
 * `byCat` with. It is here, named, beside the finer answer rather than spelled as a table
 * lookup at each of its readers, because the whole family of defect this pair produces is
 * a reader consulting one of them while meaning the other -- which is what served a whole
 * net worth under the heading of one SCPI.
 *
 * Nothing may switch a reader from `accountCategoryOf` to this one to make a figure about
 * today easier: this answers what a stored point already says, and nothing else.
 */
export function storedCategoryOf(account: { type: string }): string {
  return ACCOUNT_CATEGORY[account.type] ?? 'autre';
}

/**
 * Every category a stored point can carry a figure under, derived the way
 * `ACCOUNT_CATEGORIES` is derived, and from the other of the two answers.
 *
 * The pair is the point: one list per grouping, each one asking its own function of every
 * account shape the domain allows, so neither can be spelled out by hand and neither can
 * drift from the function it stands for. `papier` is in the first and not in this one, and
 * that difference is a fact about the stored history rather than an omission -- see
 * `accountCategoryOf` for why those points are not re-split.
 *
 * What reads it is whatever has to name the bands a stored breakdown can hold:
 * `WEALTH_CATEGORIES` in the API is that list minus the debts, and its own test refuses
 * the next category added to the domain that does not join it.
 */
export const STORED_CATEGORIES: readonly string[] = [
  ...new Set(ACCOUNT_TYPES.map((type) => storedCategoryOf({ type }))),
];

/**
 * Whether the stored net-worth points can be read as a figure for this filter, on this
 * reader's own accounts.
 *
 * The two groupings differ on one shape -- a share of paper real estate, filed with the
 * walls by the type alone and apart from them by `accountCategoryOf` -- so a stored point
 * answers for a filter naming `papier` or `immobilier` only while the reader holds no such
 * share. Hold one and neither word means what the stored breakdown means by it: `papier`
 * is a key those points have never carried, so summing it draws a flat zero under a real
 * holding, and `immobilier` is the walls plus the very share the reader clicked away from
 * the walls to look at.
 *
 * Asked of the accounts and not of the category names, because that is the question. A
 * reader who owns no SCPI has a stored `immobilier` band that is exactly their walls, and
 * valuing it again would be a second opinion of a figure the history already holds -- two
 * arithmetics for one curve, which this application refuses everywhere else for the same
 * reason. Only where the two really disagree about a row is the stored reading wrong, and
 * there it is wrong by the whole value of that row.
 *
 * False is an instruction to value the days from the dated facts instead -- by
 * `historyValuer`, the rule the stored history is itself written with -- and never an
 * instruction to draw the zero. It is not an instruction to re-split the stored points:
 * see `accountCategoryOf` for why those cannot be rewritten.
 */
export function storedHistoryFits(
  accounts: readonly { type: string; realEstateKind?: string | null }[],
  categories: readonly string[],
): boolean {
  return !accounts.some((account) => {
    const shown = accountCategoryOf(account);
    const stored = storedCategoryOf(account);
    return shown !== stored && (categories.includes(shown) || categories.includes(stored));
  });
}

/**
 * How many bands one stacked chart may draw, whatever it is a stack of.
 *
 * Ten, and the number comes from the drawing rather than from taste: the rotating
 * palette a per-item stack takes its hues from (`PALETTE` in `apps/web/src/lib/
 * assetClasses.ts`) holds ten, then wraps. An eleventh band therefore shares a hue with
 * the first, and two bands in one colour cannot be told apart in a legend of amounts --
 * which is the very thing `CATEGORY_COLOR` beside it refuses for a ring.
 *
 * The wealth stack never reaches it: `WEALTH_CATEGORIES` has eight members and that is
 * the whole of what it can draw. A stack of the accounts filed in one category can reach
 * it easily, so past ten bands the smallest are folded into one that stands for them; the
 * criterion for which keep a band of their own belongs to whoever folds, and is written
 * there (`AccountPerformanceService.compositionOf`).
 *
 * Here rather than in either app because both halves of that bargain need it: the API
 * folds to this number, and the web draws what it was handed knowing no two bands can
 * share a hue. Two copies of it would be one copy too many the day the palette grows.
 */
export const MAX_STACK_BANDS = 10;

/**
 * The key of the one band that stands for the parts a stack had no room to name.
 *
 * A literal, and one that cannot collide with what it sits beside: the keys of a stack of
 * accounts are cuids, and those of a stack of categories are the values of
 * `ACCOUNT_CATEGORY`, none of which is this.
 *
 * Here because both halves need the same word: the API folds under this key and the web
 * recognises it to name the band and to give it the palette's neutral hue rather than a
 * rank's. Two literals would agree until one of them was renamed.
 */
export const STACK_FOLD_KEY = 'autres';
