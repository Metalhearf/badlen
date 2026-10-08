/**
 * Domain enums shared between the API and the web app, framework-agnostic so Prisma and
 * the frontend read one source of truth. The human-readable labels live here too, one
 * table per language, because both sides render them.
 */
import { ymd } from './day.js';
import { PEA_CONTRIBUTION_CAP_EUR, SAVINGS_CONTRIBUTION_CAP_EUR } from './external-rules.js';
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
 * Shared because both ends need it for a different reason: the API stops reading at it,
 * and the browser reads a list exactly this long as one standing on the cap rather than
 * one that ended.
 */
export const TRANSACTIONS_PAGE_SIZE = 200;

/** The most rows one request ever returns, whatever it asks for. */
export const TRANSACTIONS_MAX_PAGE_SIZE = 1000;

/**
 * How many movements one request for a perimeter's month-by-month list brings back.
 *
 * Smaller than a page of the operations list because that list is a flat run a reader
 * scrolls down and this one is cut into months a reader reads.
 */
export const MOVEMENTS_PAGE_SIZE = 60;

/** The most movements one request ever brings back, whatever it asks for. */
export const MOVEMENTS_MAX_PAGE_SIZE = 600;

/**
 * How long an operation's note may be. Shared so the box on screen and the rule guarding
 * the column agree, rather than the reader discovering the bound as a refusal.
 */
export const TRANSACTION_NOTE_MAX_LENGTH = 1000;

/**
 * How long a search over the operations may be. Bounded because the term reaches a
 * `contains` over a column of a table that can hold tens of thousands of rows.
 */
export const TRANSACTION_SEARCH_MAX_LENGTH = 120;

/**
 * The plain form of a piece of text, as a search compares it: no case, no accents, no
 * hyphen or apostrophe holding two words apart.
 *
 * The ligatures are spelled out because `œ` does not decompose and a reader looking for
 * `Au Cœur du Pain` types `coeur`. The separators become a space rather than nothing, so
 * `assurance-vie` answers someone typing `assurance vie`; that step stays last because it
 * is a per-character map, which is what lets a row folded under older rules be repaired
 * without recomputing it from `label` and `note`.
 *
 * Not the database's job: Postgres folds accents with `unaccent`, whose `CREATE
 * EXTENSION` needs superuser, so a self-hosted instance on a managed Postgres could not
 * install it and the search would answer nothing there.
 *
 * Both sides of the comparison pass through here: the write path folds what it stores
 * (`transactionSearchText`), the query path folds what the reader typed. Changing this
 * without a migration leaves every folded row on the old rules, which
 * `search-fold.live.test.ts` says out loud. Not `normalizeLabel` in the API, which folds
 * to UPPERCASE to match categorization rules.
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
 * Joined by a newline rather than a space so a term cannot straddle the join and match a
 * phrase appearing in neither text.
 */
export function transactionSearchText(label: string, note?: string | null): string {
  const folded = [foldForSearch(label)];
  if (note) folded.push(foldForSearch(note));
  return folded.join('\n');
}

/**
 * The two ways money moves on a statement. Read off the sign of the amount and nothing
 * else, because most imported rows carry no `type` at all; an operation of exactly zero
 * is neither and appears under neither.
 */
export const TRANSACTION_DIRECTIONS = ['in', 'out'] as const;
export type TransactionDirection = (typeof TRANSACTION_DIRECTIONS)[number];

/**
 * Buckets used for the allocation pie chart.
 *
 * `bonds` is money lent at interest and not listed bonds alone: crowdlending files here
 * because what it risks is a borrower defaulting, which is a bond's risk.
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
 * The table the two groupings are built out of: one category per account type.
 *
 * Deliberately not exported. It answers from the type alone, which makes it a third thing
 * to reach for beside the two named answers below, `accountCategoryOf` and
 * `storedCategoryOf`; those say in their name which question they answer, and a table
 * indexed by a type says nothing. Callers use one of the two functions, or read
 * `ACCOUNT_CATEGORIES` / `STORED_CATEGORIES`, which are derived from them.
 *
 * Exhaustive over AccountType, but also indexable by the raw string Prisma stores.
 */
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
 * The answer for anything grouping the accounts a reader holds today: one type covers a
 * set of walls and a share of paper real estate alike, and `realEstateKind` tells them
 * apart.
 *
 * Deliberately NOT the stored history's grouping. A snapshot's `byCat` cannot be
 * rewritten, so filing paper apart there would draw a band appearing on the day of a
 * deployment rather than on the day of a purchase.
 *
 * What it can answer is `ACCOUNT_CATEGORIES` below, derived from it rather than listed
 * again: that is what a route validating a requested category validates against.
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
 * Derived rather than naming `passif`, so a second debt type joins this answer the moment
 * it is mapped, and a debt type filed alongside assets makes the category read as an
 * asset one, which is what it would then be.
 */
export function isLiabilityCategory(key: string): boolean {
  const types = Object.keys(ACCOUNT_CATEGORY).filter((t) => ACCOUNT_CATEGORY[t] === key);
  return types.length > 0 && types.every(isLiabilityAccount);
}

/**
 * The account types whose money in and money out this application knows the date of, and
 * therefore the only ones whose return it can state.
 *
 * A value rising by a thousand euros has either gained a thousand or been paid a
 * thousand, and the only record telling the two apart is the dated lot. The four named
 * take their value from the lines they hold, which is where a lot can exist; the other
 * seven carry a balance somebody typed, and typing 8 000 where 7 500 stood records
 * neither a deposit nor a month of interest.
 *
 * Named rather than derived: a type added to ACCOUNT_TYPES is out of this answer until
 * somebody points at what records its flows. `BALANCE_CHANGE_KINDS` below is not enough
 * to join it, because a return needs every flow of the period dated and one unqualified
 * step leaves them unknown.
 */
export const DATED_FLOW_ACCOUNT_TYPES = ['pea', 'av', 'cto', 'crypto_wallet'] as const;

/** Whether this account type's deposits and withdrawals are dated. See the list above. */
export function recordsDatedFlows(type: string): boolean {
  return (DATED_FLOW_ACCOUNT_TYPES as readonly string[]).includes(type);
}

/**
 * What a reader can say the step between two typed balances was: did the account produce
 * this, or did somebody move the money.
 *
 * Two answers and not four, because the words on screen follow the direction of the step;
 * storing it again would store the sign of a figure that is already signed. Absent is the
 * third state and the one every step starts in: a default of either would be a guess
 * printed as a fact.
 */
export const BALANCE_CHANGE_KINDS = ['earnings', 'transfer'] as const;

/** What a reader said one step between two typed balances was. */
export type BalanceChangeKind = (typeof BALANCE_CHANGE_KINDS)[number];

/**
 * The same question of a whole category, answered yes only when every type filed under it
 * does. Not "at least one": a category is read as one pot, and a single account whose
 * deposits go unrecorded would have the return credit the market with those savings.
 */
export function categoryRecordsDatedFlows(key: string): boolean {
  const types = Object.keys(ACCOUNT_CATEGORY).filter((t) => ACCOUNT_CATEGORY[t] === key);
  return types.length > 0 && types.every(recordsDatedFlows);
}

const CATEGORY_LABELS: Localized<Record<string, string>> = {
  fr: {
    courant: 'Comptes courants',
    livret: 'Livrets',
    investissement: 'Actions & fonds',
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
 * What one contribution is worth per month, as a multiplier on its amount. Kept as the
 * ratio and applied in Decimal by the caller: fifty-two weeks over twelve months is
 * 4.333..., and rounding it to four loses a fortnight a year.
 */
export function contributionsPerMonth(frequency: ContributionFrequency): number {
  return PER_YEAR[frequency] / 12;
}

/**
 * How a reserve of `months` of expenses reads: exposed, serene, or more than it needs.
 *
 * The bounds are the course's own: it gives three overlapping ranges, "about 1 to 6
 * months in a very stable situation, 3 to 9 in an intermediate one, 6 to 12 when income
 * is irregular". Three is the floor of being covered, nine the top of the middle range.
 * `course.json` is the source; if that paragraph changes the constants follow it, never
 * the reverse.
 *
 * This answers a reader who has stated nothing of their own. Once they state a target,
 * that target is the question instead and `emergencyFundStatus` below answers it.
 *
 * A diagnostic and never a target: one number cannot be both the goal and the line past
 * which the goal is overshot, so the one sentence that recommends names
 * `CUSHION_SERENE_FROM` alone, as a floor. Moving either bound invalidates the prose
 * written around it, which does not follow the constants: the advice service's
 * `messages.ts` interpolates them, but `learn.json` states a range in words.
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
 * The share of the target under which a reserve is short rather than nearly there. Not a
 * number about reserves: it is where a progress bar stops reading as progress.
 */
export const CUSHION_NEAR_SHARE = 0.6;

/**
 * Where a reserve stands against the months its reader asked for, which is the question
 * once they have asked for any: a reader who wants twelve months and covers ten has
 * overshot nothing, and `cushionBand` would call that money ample.
 *
 * The thresholds belong to the three screens that judge a cushion, together. A target of
 * zero is not a target and this says nothing about one.
 */
export function emergencyFundStatus(covered: number, targetMonths: number): EmergencyFundStatus {
  if (covered >= targetMonths) return 'good';
  return covered >= targetMonths * CUSHION_NEAR_SHARE ? 'ok' : 'low';
}

export type GoalTrajectory = 'onTime' | 'close' | 'behind';

/**
 * The slack a running goal keeps to read as on time, as a share of its own horizon.
 *
 * A share and never a number of months: three months is nothing on a twenty-year goal
 * and everything on a one-year one, and one figure for both would make every long goal
 * comfortable and every short one thin.
 *
 * A tenth, because that is what one skipped contribution in ten costs. A plan whose
 * landing month sits inside the last tenth of its horizon no longer lands on the date if
 * one payment in ten fails to happen; above that it still does. Nothing here claims the
 * reader will miss one: the share is a scale for the slack, picked so the middle band is
 * a statement the arithmetic can back rather than a feeling about three months.
 */
export const GOAL_CLOSE_SHARE = 0.1;

/**
 * Where a goal's stated rhythm lands against the date its reader set.
 *
 * `monthsToReach` is how many months of contributions still have to be made, counted from
 * today; `monthsLeft` is how many months are left before the date, counted the same way.
 * Both are months, so the difference is the slack, and `horizonMonths` is only the scale
 * the slack is read on.
 *
 * `monthsLeft` and not the horizon: a goal set a year ago with a four-year horizon has
 * three years left, and a rule reading the horizon would credit it with the year it has
 * already spent.
 *
 * Three states and no fourth, because the question has three answers: it lands before the
 * date with room, it lands inside the last stretch of it, it lands after. A goal with no
 * rhythm to project, no date to project against, or no money left to cover is not a
 * fourth answer and never reaches here; its caller says nothing instead.
 */
export function goalTrajectory(
  monthsToReach: number,
  monthsLeft: number,
  horizonMonths: number,
): GoalTrajectory {
  const slack = monthsLeft - monthsToReach;
  if (slack < 0) return 'behind';
  return slack < horizonMonths * GOAL_CLOSE_SHARE ? 'close' : 'onTime';
}

/**
 * The two requirements a safety cushion account has to meet: no risk to the capital and
 * money available immediately. Everything but a current account and a passbook fails one
 * of them.
 *
 * Names the two that pass rather than the nine that do not, so a type added to
 * ACCOUNT_TYPES is excluded until somebody argues it in.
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
 * A stated balance on a passbook IS the account; a stated balance on a PEA sits BESIDE
 * the securities. Both are the same `ManualBalance` row, and only the second is a pocket.
 * A PEA and a CTO each pair a securities account with a cash one, and a crypto wallet
 * holds euros that cannot be a line, since a line here is a coin priced by a source.
 *
 * `av` looks like it belongs and does not: an assurance-vie has no compte espèces, and
 * the support that looks like cash is the fonds en euros, a guaranteed interest-bearing
 * support that would be hidden from the allocation by being called cash.
 *
 * Named type by type, so a type added to ACCOUNT_TYPES has no pocket until somebody
 * argues it one. A pocket at zero is the ordinary state of a PEA.
 */
export function hasCashPocket(type: string): boolean {
  return type === 'pea' || type === 'cto' || type === 'crypto_wallet';
}

/**
 * The legal ceiling on what may be PAID INTO an envelope of this type, in euros. Absent
 * from the table means no ceiling of this kind.
 *
 * The ceiling is on the payments, not on the value: gains and reinvested dividends
 * consume none of it, so a PEA worth 300 000 EUR is an ordinary PEA. No screen may take
 * the value it already has and call it consumption. And this application knows nothing
 * about the payments, since neither a buy order nor a cash-flow operation is a versement;
 * the amount paid in is a figure the reader states (`Account.contributionsEur`).
 *
 * Only `pea` is in the table. The PEA-PME has its own ceiling but no value in
 * ACCOUNT_TYPES, so a reader who holds one files it under `pea` and a table entry would
 * apply the wrong ceiling. The PEA jeunes cap is a fact about a person and a year. A
 * `savings` livret is capped per product rather than per type, and one row cannot say
 * which product it is.
 *
 * The figures themselves are `external-rules.ts`, with the article that sets each one and
 * the day it took effect. This table only says which type carries which.
 *
 * What a gain is taxed at is `tax.ts`.
 */
export const CONTRIBUTION_CAP_EUR: Partial<Record<AccountType, number>> = {
  pea: PEA_CONTRIBUTION_CAP_EUR,
};

/**
 * The ceiling on payments into this type of account, or null where there is none. See
 * the table above for what the number means, and above all for what it does not.
 */
export function contributionCapEur(type: string): number | null {
  return CONTRIBUTION_CAP_EUR[type as AccountType] ?? null;
}

/**
 * The account types whose opening date the application actually reads: the ones where the
 * answer changes something computed.
 *
 * A PEA and an assurance-vie each start a count to a tax threshold (`tax.ts` holds the
 * years and the rates); a loan's date is its first instalment, without which there is no
 * amortization schedule at all and the equity on the property it funds reads as if the
 * debt were repaid. The other eight are out, including the two where the column carries a
 * real-world meaning nothing computes with.
 *
 * Names the three that are in, so a type added to ACCOUNT_TYPES is left out until
 * somebody points at the code that reads its date.
 */
export const OPENING_DATE_ACCOUNT_TYPES = ['pea', 'av', 'loan'] as const;

/**
 * The word this account's `openedAt` goes by, wherever it is asked for: an envelope is
 * opened, an object is bought, a property is acquired. The reader who typed a purchase
 * date has to meet that same word when they come to correct it.
 *
 * A type absent from the table is opened, which is what most accounts are.
 */
export type OpeningDateWord = 'opening' | 'purchase' | 'acquisition' | 'start';

/**
 * What this date means for a type: its word, and whether a day ahead is one of its days.
 * Two questions in one table so a type added tomorrow inherits both answers at once, or
 * neither.
 *
 * `futureIsReal` is false almost everywhere: nothing is opened, bought or acquired
 * tomorrow, so a day ahead is a typo and the maturity computed from it recedes instead of
 * arriving. A loan is the exception, because a mortgage signed today whose first
 * instalment falls next month is the ordinary way one starts.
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
 * Whether `YYYY-MM-DD` names a day of the calendar and not merely a string shaped like
 * one. `new Date('2026-02-29')` is not an invalid date: it rolls forward to 1 March, so a
 * 29/02 becomes a schedule starting a month later with no error. Only the round trip
 * through `Date` tells the two apart.
 */
export function isRealDay(iso: string): boolean {
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && ymd(parsed) === iso;
}

/**
 * The oldest day a figure may be stated for.
 *
 * A floor exists because the shape check alone accepts `1066-10-14`, and a balance or an
 * operation filed there is not a reader's mistake anyone will notice: it sorts first for
 * ever and weighs on every series built from the account. Set where no personal account
 * statement can honestly begin, so it refuses a mis-read year and nothing else.
 */
export const EARLIEST_STATED_DAY = '1900-01-01';

/**
 * The furthest day ahead a figure may be stated for: tomorrow, in UTC.
 *
 * ONE DAY OF TOLERANCE, for the reason the account opening date takes the same one:
 * "today" is a statement about the READER's calendar and not the server's, local offsets
 * run from UTC-12 to UTC+14, and Paris at 00h30 is already the 7th where Greenwich is
 * still the 6th. Accepting up to `today + 1` therefore cannot refuse a day the reader
 * calls today, and it needs no offset in the body and no client clock to trust.
 */
export function latestStatableDay(now: Date = new Date()): string {
  return ymd(new Date(now.getTime() + 86_400_000));
}

/**
 * Whether `YYYY-MM-DD` names a day a figure may be stated for: a day of the calendar, no
 * older than `EARLIEST_STATED_DAY`, no later than `latestStatableDay`.
 *
 * The window is the half of this rule nothing used to carry, and its absence was the
 * costliest thing measured on the import surface: a balance posted for the year 2999 is
 * the newest one the account has and stays so, so the account is valued at that figure
 * until somebody finds the row and deletes it by hand. A year mis-read off a scanned
 * statement is all it takes.
 *
 * Compared as strings, which is sound for a fixed-width ISO day and keeps the comparison
 * free of a second timezone.
 */
export function isStatableDay(iso: string, now: Date = new Date()): boolean {
  return isRealDay(iso) && iso >= EARLIEST_STATED_DAY && iso <= latestStatableDay(now);
}

/**
 * What a `real_estate` account can be filed under (`Account.realEstateKind`). Stored
 * values rather than identifiers: they are the strings in the column. `''` beside them
 * means "not stated", which the API reads as an instruction to clear it.
 *
 * Here so that the interface and the route enforce one list: the translation lookup has
 * no fallback, so a value the API accepts and the dialog never offers renders on the
 * property card as its own key. Each value needs a `realEstate.kind.<value>` entry in
 * both locale files.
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
 * Which regulated product a `savings` account is (`Account.savingsProduct`). Stored values
 * rather than identifiers: they are the strings in the column, and `''` beside them is
 * what the API reads as an instruction to clear it.
 *
 * The column exists because the ceiling on a passbook is set per product and not per type:
 * a Livret A stops at 22 950 EUR and a livret jeune at 1 600, and one row reading
 * `type = 'savings'` cannot say which. Guessing from the name is the one thing this must
 * not do -- two banks both call a taxable in-house passbook "Livret", and a reader's
 * "Livret A" may be either.
 *
 * `autre` closes the list and is not a gap: a boosted in-house passbook, a term deposit or
 * a foreign account is a real answer, and one the application must be able to hear.
 * Nothing is said about its ceiling, because it has none the law wrote.
 *
 * Each value needs an `accounts.savingsProduct.<value>` entry in both locale files.
 */
export const SAVINGS_PRODUCTS = [
  'livret_a',
  'ldds',
  'lep',
  'livret_jeune',
  'pel',
  'cel',
  'autre',
] as const;

/** Which regulated product a passbook is. See the list above. */
export type SavingsProduct = (typeof SAVINGS_PRODUCTS)[number];

/**
 * The ceiling on payments into this savings product, or null where there is none to state:
 * `autre`, a product this build cannot name, and above all a passbook whose holder has not
 * said which one it is.
 *
 * Null is "not known" and never "no ceiling", and the difference is the whole of why the
 * column is asked for: a screen that fell back on a Livret A's 22 950 EUR for a passbook
 * nobody has named would put a legal figure about the wrong product in front of a reader.
 *
 * What the figure counts is `SAVINGS_CONTRIBUTION_CAP_EUR`, in `external-rules.ts`, with
 * the article that sets each one: the payments, never the balance. Interest is added past
 * the ceiling and earns interest of its own.
 */
export function savingsCapEur(product: string | null | undefined): number | null {
  if (!product) return null;
  return SAVINGS_CONTRIBUTION_CAP_EUR[product] ?? null;
}

/**
 * The order every surface lists the categories in, commonest holding first, with `passif`
 * and `autre` closing it because a debt is not something owned and `autre` is the bucket.
 *
 * A list and not a sort on the labels, which would order them differently in each
 * language. It decides where a category is shown and never whether: one missing from here
 * still appears, last, and `domain.test.ts` refuses a category nobody has placed.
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
 * Derived by asking `accountCategoryOf`, the finer of the two answers, of every account
 * shape the domain allows: refining that function adds the category here on the same
 * edit, so no category can be both displayed and unknown. Not the grouping the stored
 * net-worth history is written under.
 *
 * Here rather than beside that function because the derivation needs `REAL_ESTATE_KINDS`.
 * Sorted by `CATEGORY_ORDER`, so reading it in order is reading the order shown.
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
 * The category the stored net-worth history files an account under: its type alone, as
 * `SnapshotsService` writes every point's `byCat`. Named beside the finer answer rather
 * than spelled as a table lookup at each reader, because the defect this pair produces is
 * a reader consulting one while meaning the other. Nothing may switch from
 * `accountCategoryOf` to this one to make a figure about today easier.
 */
export function storedCategoryOf(account: { type: string }): string {
  return ACCOUNT_CATEGORY[account.type] ?? 'autre';
}

/**
 * Every category a stored point can carry a figure under, derived from `storedCategoryOf`
 * the way `ACCOUNT_CATEGORIES` is derived from the other answer, so neither list can
 * drift from the function it stands for. `papier` is in the first and not in this one,
 * which is a fact about the stored history rather than an omission.
 */
export const STORED_CATEGORIES: readonly string[] = [
  ...new Set(ACCOUNT_TYPES.map((type) => storedCategoryOf({ type }))),
];

/**
 * Whether the stored net-worth points can be read as a figure for this filter, on this
 * reader's own accounts.
 *
 * The two groupings differ on one shape, a share of paper real estate, so a stored point
 * answers for `papier` or `immobilier` only while the reader holds none: `papier` is a key
 * those points never carried, and `immobilier` is the walls plus the very share the reader
 * clicked away from them to look at.
 *
 * Asked of the accounts and not of the category names, because a reader who owns no SCPI
 * has a stored `immobilier` band that is exactly their walls, and valuing it again would
 * be a second arithmetic for one curve.
 *
 * False is an instruction to value the days from the dated facts instead, by
 * `historyValuer`, and never to draw the zero or to re-split the stored points.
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
 * The number comes from the drawing: the rotating palette a per-item stack takes its hues
 * from (`PALETTE` in `apps/web/src/lib/assetClasses.ts`) holds ten, then wraps, and two
 * bands in one colour cannot be told apart in a legend of amounts. Past ten the smallest
 * are folded into one band that stands for them, by whoever folds
 * (`AccountPerformanceService.compositionOf`).
 *
 * Here because both halves need it: the API folds to this number, the web draws what it
 * was handed knowing no two bands share a hue.
 */
export const MAX_STACK_BANDS = 10;

/**
 * The key of the one band that stands for the parts a stack had no room to name. It
 * cannot collide with what it sits beside: a stack of accounts is keyed by cuids, a stack
 * of categories by the values of `ACCOUNT_CATEGORY`. Shared because the API folds under
 * it and the web recognises it to give that band the palette's neutral hue.
 */
export const STACK_FOLD_KEY = 'autres';
