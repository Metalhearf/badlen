/**
 * Domain enums shared between the API and the web app, with their labels in each language,
 * since both sides render them.
 */
import { Decimal } from 'decimal.js';
import { ymd } from './day.js';
import { PEA_CONTRIBUTION_CAP_EUR, SAVINGS_CONTRIBUTION_CAP_EUR } from './external-rules.js';
import { DEFAULT_LOCALE, pick, type Locale, type Localized } from './locale.js';
import { unitsToCover } from './money.js';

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
 * How many operations one request for the transaction list brings back. The browser reads
 * a list exactly this long as standing on the cap rather than ended.
 */
export const TRANSACTIONS_PAGE_SIZE = 200;

/** The most rows one request ever returns, whatever it asks for. */
export const TRANSACTIONS_MAX_PAGE_SIZE = 1000;

/** How many movements one request brings back: fewer, since this list is read by month. */
export const MOVEMENTS_PAGE_SIZE = 60;

/** The most movements one request ever brings back, whatever it asks for. */
export const MOVEMENTS_MAX_PAGE_SIZE = 600;

/** How long an operation's note may be, shared so the box and the column agree. */
export const TRANSACTION_NOTE_MAX_LENGTH = 1000;

/** How long a label or counterparty may be, from the edit dialog, an import or a restore. */
export const TRANSACTION_LABEL_MAX_LENGTH = 200;

/** The first `max` UTF-16 units of a text, never half of a surrogate pair. */
export const clip = (text: string, max: number): string =>
  text.length <= max ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

/** How long a search may be: it reaches a `contains` over tens of thousands of rows. */
export const TRANSACTION_SEARCH_MAX_LENGTH = 120;

/**
 * The plain form of a piece of text, as a search compares it: no case, no accents, no
 * hyphen or apostrophe holding two words apart.
 *
 * `œ` does not decompose, so the ligatures are spelled out (`coeur` finds `Cœur`). The
 * separator step stays last: a per-character map is what lets old rows be repaired without
 * a refold. Not the database's job: `unaccent` needs superuser.
 *
 * Both sides of the comparison pass through here; changing it needs a migration of the
 * stored rows. Not the API's `normalizeLabel`, which folds to UPPERCASE for categorization.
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
 * Everything searchable about an operation, folded, as `searchText` holds it. Joined by a
 * newline so a term cannot straddle the two texts.
 */
export function transactionSearchText(label: string, note?: string | null): string {
  const folded = [foldForSearch(label)];
  if (note) folded.push(foldForSearch(note));
  return folded.join('\n');
}

/**
 * The two ways money moves on a statement, read off the sign of the amount: most imported
 * rows carry no `type`. Zero is neither.
 */
export const TRANSACTION_DIRECTIONS = ['in', 'out'] as const;
export type TransactionDirection = (typeof TRANSACTION_DIRECTIONS)[number];

/**
 * What the list of operations can be ordered by. `amount` is the size of the movement,
 * sign left aside, so the biggest expense and the biggest income lead the same list.
 */
export const TRANSACTION_SORTS = ['date', 'amount'] as const;
export type TransactionSort = (typeof TRANSACTION_SORTS)[number];
export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/**
 * Buckets used for the allocation pie chart. `bonds` is money lent at interest:
 * crowdlending risks a borrower's default, which is a bond's risk.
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
    bonds: 'Obligations et prêts',
    equities: 'Actions / ETF',
    crypto: 'Crypto',
    real_estate: 'Immobilier',
    collectible: 'Objets & collections',
    other: 'Autre',
  },
  en: {
    cash: 'Cash',
    bonds: 'Bonds and loans',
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
 * The same classes as they read inside a sentence: French needs the article ("les
 * liquidités dominent"), and `plural` carries the number the verb agrees with, which
 * differs between languages ("Les liquidités pèsent", "Cash weighs").
 */
const ASSET_CLASS_PHRASES: Localized<Record<AssetClass, AssetClassSubject>> = {
  fr: {
    cash: { text: 'Les liquidités', plural: true },
    bonds: { text: 'Les obligations et prêts', plural: true },
    equities: { text: 'Les actions / ETF', plural: true },
    crypto: { text: 'La crypto', plural: false },
    real_estate: { text: "L'immobilier", plural: false },
    collectible: { text: 'Les objets & collections', plural: true },
    other: { text: 'La catégorie "autre"', plural: false },
  },
  en: {
    cash: { text: 'Cash', plural: false },
    bonds: { text: 'Bonds and loans', plural: true },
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
 * The table the two groupings are built from: one category per account type. Not exported:
 * callers use `accountCategoryOf` or `storedCategoryOf`, whose names say which question
 * they answer. Indexable by the raw string Prisma stores.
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
 * The category one account is filed under today, its kind included: `realEstateKind`
 * tells walls from paper real estate.
 *
 * NOT the stored history's grouping: a snapshot's `byCat` cannot be rewritten, so paper
 * filed apart there would appear on a deployment day. `ACCOUNT_CATEGORIES` is derived
 * from it.
 */
export function accountCategoryOf(account: {
  type: string;
  realEstateKind?: string | null;
}): string {
  if (account.type === 'real_estate' && account.realEstateKind === 'scpi') return 'papier';
  return ACCOUNT_CATEGORY[account.type] ?? 'autre';
}

/**
 * Whether a category holds debts. Derived from the types mapped to it, so a second debt
 * type joins it once mapped.
 */
export function isLiabilityCategory(key: string): boolean {
  const types = Object.keys(ACCOUNT_CATEGORY).filter((t) => ACCOUNT_CATEGORY[t] === key);
  return types.length > 0 && types.every(isLiabilityAccount);
}

/**
 * The account types whose money in and out this application knows the date of, the only
 * ones whose return it can state: a dated lot is the only record telling a gain from a
 * deposit, and lots live on lines. A typed balance records neither.
 *
 * Named, not derived: a new type stays out until something records its flows.
 * `BALANCE_CHANGE_KINDS` is not enough, since one unqualified step leaves a period unknown.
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
 * The same question of a whole category: yes only when every type under it does, or one
 * unrecorded account's savings would be credited to the market.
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
 * Account type labels. French product names (PEA, assurance-vie) stay in English too:
 * translated, they would name products that do not exist.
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
 * Months of contributions that cover `missing`, with no return, rounded up: a part-month of
 * saving has not happened yet. Over a year of each, so no rhythm is rounded to the cent first.
 */
export function monthsToCover(
  missing: Decimal.Value,
  contribution: Decimal.Value,
  frequency: ContributionFrequency,
): number | null {
  return unitsToCover(
    new Decimal(missing).mul(12),
    new Decimal(contribution).mul(PER_YEAR[frequency]),
  );
}

/**
 * How a reserve of `months` of expenses reads, for a reader who stated no target of their
 * own (otherwise `emergencyFundStatus`). The bounds are the course's (`course.json`):
 * "about 1 to 6 months in a very stable situation, 3 to 9 in an intermediate one, 6 to 12
 * when income is irregular"; three is the floor of being covered, nine the top of the
 * middle range. A diagnostic, never a target: only `CUSHION_SERENE_FROM` is recommended,
 * as a floor. `learn.json` states the range in words and does not follow the constants.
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

/** The share of the target under which a reserve is short: where a bar stops reading as progress. */
export const CUSHION_NEAR_SHARE = 0.6;

/**
 * Where a reserve stands against the months its reader asked for: wanting twelve and
 * covering ten overshoots nothing, which `cushionBand` would call ample. A zero target
 * is no target.
 */
export function emergencyFundStatus(covered: number, targetMonths: number): EmergencyFundStatus {
  if (covered >= targetMonths) return 'good';
  return covered >= targetMonths * CUSHION_NEAR_SHARE ? 'ok' : 'low';
}

export type GoalTrajectory = 'onTime' | 'close' | 'behind';

/**
 * The slack a running goal keeps to read as on time, as a share of its own horizon: three
 * months is nothing on twenty years and everything on one. A tenth is what one skipped
 * contribution in ten costs.
 */
export const GOAL_CLOSE_SHARE = 0.1;

/**
 * Where a goal's stated rhythm lands against the date its reader set: the months of
 * contributions still needed against `monthsLeft` (not the horizon, which would credit a
 * year already spent), on the horizon's scale. A goal with nothing to project never
 * reaches here.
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
 * The two requirements of a safety cushion account: no risk to the capital, money
 * available immediately. Names the two that pass, so a new type is out until argued in.
 */
export function isCushionEligibleAccount(type: string): boolean {
  return type === 'checking' || type === 'savings';
}

/** Whether an account can fund a goal at all: every type but a debt. */
export function isGoalEligibleAccount(type: string): boolean {
  return !isLiabilityAccount(type);
}

/**
 * Whether this type of account holds cash beside its lines. A stated balance on a passbook
 * IS the account; on a PEA it sits BESIDE the securities. Not `av`: an assurance-vie has
 * no compte espèces, and its fonds en euros would vanish from the allocation as cash.
 * Named type by type; a pocket at zero is the ordinary state of a PEA.
 */
export function hasCashPocket(type: string): boolean {
  return type === 'pea' || type === 'cto' || type === 'crypto_wallet';
}

/**
 * The legal ceiling on what may be PAID INTO an envelope of this type, in euros; absent
 * means no ceiling of this kind.
 *
 * On the payments, not the value: a PEA worth 300 000 EUR is ordinary, and no screen may
 * read its value as consumption. The payments are a figure the reader states
 * (`Account.contributionsEur`).
 *
 * Only `pea`: a PEA-PME is filed under `pea` and would get the wrong ceiling, the PEA
 * jeunes cap belongs to a person, and a livret is capped per product. The figures and their
 * articles are in `external-rules.ts`.
 */
export const CONTRIBUTION_CAP_EUR: Partial<Record<AccountType, number>> = {
  pea: PEA_CONTRIBUTION_CAP_EUR,
};

/** The ceiling on payments into this type of account, or null; see the table above. */
export function contributionCapEur(type: string): number | null {
  return CONTRIBUTION_CAP_EUR[type as AccountType] ?? null;
}

/**
 * The account types whose opening date the application reads: a PEA and an assurance-vie
 * start a count to a tax threshold (`tax.ts`), a loan's first instalment starts its
 * schedule. Named, so a new type is out until code reads its date.
 */
export const OPENING_DATE_ACCOUNT_TYPES = ['pea', 'av', 'loan'] as const;

/**
 * The word this account's `openedAt` goes by: an envelope is opened, an object bought, a
 * property acquired. Absent from the table: opened.
 */
export type OpeningDateWord = 'opening' | 'purchase' | 'acquisition' | 'start';

/**
 * What this date means for a type: its word, and whether a day ahead is real. A day ahead
 * is a typo almost everywhere; a loan whose first instalment falls next month is ordinary.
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
 * The oldest day a figure may be stated for: the shape check alone accepts `1066-10-14`,
 * which would sort first for ever. Set where no personal statement can begin.
 */
export const EARLIEST_STATED_DAY = '1900-01-01';

/**
 * The furthest day ahead a figure may be stated for: tomorrow, in UTC. One day of
 * tolerance: offsets run from UTC-12 to UTC+14, so `today + 1` never refuses a day the
 * reader calls today, with no client clock to trust.
 */
export function latestStatableDay(now: Date = new Date()): string {
  return ymd(new Date(now.getTime() + 86_400_000));
}

/**
 * Whether `YYYY-MM-DD` names a day a figure may be stated for: a day of the calendar
 * between `EARLIEST_STATED_DAY` and `latestStatableDay`. A balance dated 2999 would stay
 * the account's newest for ever. Compared as strings, sound for a fixed-width ISO day.
 */
export function isStatableDay(iso: string, now: Date = new Date()): boolean {
  return isRealDay(iso) && iso >= EARLIEST_STATED_DAY && iso <= latestStatableDay(now);
}

/**
 * What a `real_estate` account can be filed under (`Account.realEstateKind`), as stored;
 * `''` means "not stated" and clears it. Shared so the dialog and the route offer one
 * list. Each value needs a `realEstate.kind.<value>` entry in both locale files.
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
 * Which regulated product a `savings` account is (`Account.savingsProduct`), as stored;
 * `''` clears it. The ceiling is per product (Livret A 22 950 EUR, livret jeune 1 600),
 * and never guessed from the name. `autre` is a real answer, with no legal ceiling.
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
 * The ceiling on payments into this savings product, or null: `autre`, an unknown
 * product, or one the holder has not named. Null is "not known", never "no ceiling",
 * and never a fallback to the Livret A's. The figures and their articles are in
 * `external-rules.ts`; they count payments, never the balance.
 */
export function savingsCapEur(product: string | null | undefined): number | null {
  if (!product) return null;
  return SAVINGS_CONTRIBUTION_CAP_EUR[product] ?? null;
}

/**
 * The order every surface lists the categories in, commonest first, `passif` and `autre`
 * last. A list, not a sort on labels that differ by language. A category missing here
 * still shows, last; `domain.test.ts` refuses one nobody placed.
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
 * Every category an account can be filed under, and so every category a request may
 * name: derived by asking `accountCategoryOf` of every account shape, so none can be
 * displayed and unknown. Sorted by `CATEGORY_ORDER`.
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
 * `SnapshotsService` writes `byCat`. Nothing may switch to this from `accountCategoryOf`
 * to make a figure about today easier.
 */
export function storedCategoryOf(account: { type: string }): string {
  return ACCOUNT_CATEGORY[account.type] ?? 'autre';
}

/**
 * Every category a stored point can carry, derived from `storedCategoryOf`. `papier` is
 * not in it: a fact about the stored history.
 */
export const STORED_CATEGORIES: readonly string[] = [
  ...new Set(ACCOUNT_TYPES.map((type) => storedCategoryOf({ type }))),
];

/**
 * Whether the stored net-worth points can answer for this filter, on this reader's own
 * accounts: they differ only on paper real estate, so `papier` or `immobilier` fits only
 * while the reader holds none. False means value the days by `historyValuer`, never
 * draw zero or re-split the stored points.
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
 * How many bands one stacked chart may draw: the rotating palette (`PALETTE` in
 * `apps/web/src/lib/assetClasses.ts`) holds ten before it wraps. The smallest past ten
 * fold into one (`AccountPerformanceService.compositionOf`).
 */
export const MAX_STACK_BANDS = 10;

/**
 * The key of the band standing for the parts a stack had no room to name; it collides
 * with no account id and no category. The web gives it the neutral hue.
 */
export const STACK_FOLD_KEY = 'autres';

/**
 * The light drawn behind the overview's cards, in the order Settings lists it. The keys are
 * stored with the account, so they keep their spelling.
 */
export const GRADIENTS = ['none', 'arc', 'ribbon', 'satin'] as const;
export type Gradient = (typeof GRADIENTS)[number];

/**
 * Time windows offered on the dashboard.
 *
 * The keys are stored: `'24h'` is what a reader's saved default period reads, so it keeps
 * its spelling although the label above it now says one day.
 */
export const TIME_WINDOWS = [
  '24h',
  '7d',
  '1m',
  '3m',
  'ytd',
  '1y',
  '2y',
  '3y',
  '5y',
  'all',
] as const;
export type TimeWindow = (typeof TIME_WINDOWS)[number];

/** How long the relay waits without a sign of life before its first reminder, in days. */
export const RELAY_SILENCE_DAYS = [60, 90, 180] as const;

/** Each free part of the letter to the reader's relatives: a page of writing, not a file. */
export const HAND_OVER_FIELD_MAX = 4000;
