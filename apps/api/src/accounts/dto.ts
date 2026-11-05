import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  ACCOUNT_TYPES,
  BALANCE_CHANGE_KINDS,
  LOAN_TERM_MAX_MONTHS,
  REAL_ESTATE_KINDS,
  SAVINGS_PRODUCTS,
  type AccountType,
  type BalanceChangeKind,
  type RealEstateKind,
  type SavingsProduct,
} from '@badlen/shared';
import {
  AMOUNT,
  ClearableDecimalString,
  DecimalString,
  ISO_DAY,
  PERCENT,
  POSITIVE_AMOUNT,
  QUANTITY,
} from '../common/decimal-input';
import { BicString, IbanString } from '../common/bank-input';
import { StatableDay } from '../common/day-input';
import { says, saysLimit } from '../common/dto-message';

/** Trimmed before the length is checked, so the limit counts what is stored. */
const Trimmed = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class CreateAccountDto {
  @Trimmed()
  @IsString(says('account.nameNotText'))
  @MinLength(1, saysLimit('account.nameTooShort'))
  @MaxLength(80, saysLimit('account.nameTooLong'))
  name!: string;

  @IsIn(ACCOUNT_TYPES, saysLimit('account.typeUnknown'))
  type!: AccountType;

  @IsOptional()
  @Trimmed()
  @IsString(says('account.institutionNotText'))
  @MaxLength(80, saysLimit('account.institutionTooLong'))
  institution?: string;

  @IsOptional()
  @IsString(says('account.currencyNotText'))
  @MaxLength(3, saysLimit('account.currencyTooLong'))
  currency?: string;

  // For crypto_wallet accounts.
  @IsOptional()
  @IsIn(['BTC', 'ETH'], saysLimit('account.chainUnknown'))
  chain?: 'BTC' | 'ETH';

  @IsOptional()
  @IsString(says('account.addressNotText'))
  @MaxLength(120, saysLimit('account.addressTooLong'))
  address?: string;

  /**
   * The day this account began, accepted at the door it is asked at: the screens asking
   * for it ask while creating the account. Sent afterwards, a date
   * `AccountsService.refuseADayThisDateCannotHave` turns down leaves the reader with a
   * bare row they had not finished. One request, checked once, nothing written when it
   * falls.
   */
  @IsOptional()
  @IsString(says('account.openedAtNotText'))
  openedAt?: string;

  /**
   * Which regulated product a passbook is, asked at the door it is asked at, exactly like
   * the opening day above: the form that creates a savings account asks for it there, so
   * a reader who states it never has to come back to the settings tab to finish.
   *
   * Optional at creation and for ever after. A passbook whose product nobody has stated is
   * an ordinary passbook; what it is not is a passbook this application will say anything
   * about the ceiling of.
   */
  @IsOptional()
  @IsIn(SAVINGS_PRODUCTS, saysLimit('account.savingsProductUnknown'))
  savingsProduct?: SavingsProduct;
}

/** The address a wallet that exists is read from from now on, checked as at creation. */
export class LinkAddressDto {
  @IsIn(['BTC', 'ETH'], saysLimit('account.chainUnknown'))
  chain!: 'BTC' | 'ETH';

  @Trimmed()
  @IsString(says('account.addressNotText'))
  @MaxLength(120, saysLimit('account.addressTooLong'))
  address!: string;
}

export class PatchAccountDto {
  @IsOptional()
  @Trimmed()
  @IsString(says('account.nameNotText'))
  @MinLength(1, saysLimit('account.nameTooShort'))
  @MaxLength(80, saysLimit('account.nameTooLong'))
  name?: string;

  @IsOptional()
  @Trimmed()
  @IsString(says('account.institutionNotText'))
  @MaxLength(80, saysLimit('account.institutionTooLong'))
  institution?: string;

  /**
   * The account's IBAN, and the BIC of the bank holding it. Both optional, both cleared by
   * an empty string like every other text field on this route.
   *
   * Checked rather than merely bounded, by the shared validators the web form runs before
   * it posts: a stored IBAN that fails its mod-97 checksum is a typo the reader finds out
   * about when a transfer goes missing. A BIC has no checksum, so its shape is all there
   * is to hold it to.
   */
  @IsOptional()
  @IbanString()
  iban?: string;

  @IsOptional()
  @BicString()
  bic?: string;

  @IsOptional()
  @IsBoolean(says('account.archivedNotBoolean'))
  archived?: boolean;

  // The day it was really closed or sold, which the timeline dates the closure on. Sent
  // alone it closes the account on that day; `archived: true` alone closes it today.
  @IsOptional()
  @StatableDay('account.archivedAtFormat')
  archivedAt?: string;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  costBasis?: string;

  /**
   * What the reader says they have paid into this envelope since it was opened, against
   * the ceiling its type carries (`contributionCapEur` in packages/shared). Empty string
   * clears it.
   *
   * Not the value of the account and not derived from anything stored: the ceiling is on
   * the payments, and no order and no operation here is one. Accepted on any account
   * rather than on `pea` alone, so a reader who mistyped the type of their plan does not
   * silently lose the figure; which accounts have a ceiling is decided where it is drawn.
   */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  contributions?: string;

  /**
   * What the reader declares their platform takes per year for holding this account: in
   * euros, or as a percentage of its value. One excludes the other, so writing either
   * clears the other, and an empty string clears it back to "not told" rather than zero.
   *
   * No schedule of charges is validated against: these figures are read off a statement
   * this application has never seen. Accepted on any account, like `contributions` above.
   */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  platformFeeAnnual?: string;

  @IsOptional()
  @ClearableDecimalString(PERCENT)
  platformFeeAnnualPct?: string;

  /**
   * What the reader says this account's gains are taxed at, when the ordinary case is not
   * theirs. Percentages, and an empty string clears any one of them back to the default.
   *
   * The defaults are in packages/shared (`tax.ts`), so a cleared field goes back to null
   * and never to zero. The three are independent: a household under the annual allowance
   * of a mature assurance-vie states the matured rate alone.
   *
   * Accepted on any account, like `contributions` above. `PERCENT` and not
   * `POSITIVE_AMOUNT`: a rate above 100 % is not a rate, and the column is a Decimal(9,4).
   */
  @IsOptional()
  @ClearableDecimalString(PERCENT)
  taxSocialPct?: string;

  @IsOptional()
  @ClearableDecimalString(PERCENT)
  taxIncomePct?: string;

  @IsOptional()
  @ClearableDecimalString(PERCENT)
  taxMaturedIncomePct?: string;

  // Opening / first-payment date (empty string clears it). Drives tax maturity.
  @IsOptional()
  @IsString(says('account.openedAtNotText'))
  openedAt?: string;

  // Real-estate metadata: the kind, the surface, the address, the year built.
  /**
   * What the property is filed under, out of `REAL_ESTATE_KINDS` in packages/shared, and
   * `''` to clear the column. The list is read by this decorator and by the dialog's kind
   * selector, so neither can offer what the other refuses; a value only one knows renders
   * on the property card as its own key, i18next having no fallback for one it does not
   * know.
   *
   * `@ValidateIf` and not `@IsOptional`, on the argument `changeKind` makes further down:
   * `@IsOptional` skips its validators on `null` too, and the key being present is what
   * has to run the check. So `''` clears the column and `null` under this name is refused
   * rather than treated as a second way to say the same thing.
   */
  @ValidateIf((o: PatchAccountDto) => o.realEstateKind !== undefined && o.realEstateKind !== '')
  @IsIn(REAL_ESTATE_KINDS, saysLimit('account.realEstateKindUnknown'))
  realEstateKind?: RealEstateKind | '';

  /** Which regulated product a passbook is, on the same terms as the kind above: `''`
      clears it and puts the account back to saying nothing about any ceiling. */
  @ValidateIf((o: PatchAccountDto) => o.savingsProduct !== undefined && o.savingsProduct !== '')
  @IsIn(SAVINGS_PRODUCTS, saysLimit('account.savingsProductUnknown'))
  savingsProduct?: SavingsProduct | '';

  @IsOptional()
  @IsNumber({}, says('account.areaSqmNotNumber'))
  areaSqm?: number;

  @IsOptional()
  @IsString(says('account.addressNotText'))
  @MaxLength(200, saysLimit('account.addressTooLong'))
  address?: string;

  @IsOptional()
  @IsNumber({}, says('account.builtYearNotNumber'))
  builtYear?: number;

  // Loan terms (for `loan` accounts): drive the amortization schedule.
  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  loanOriginalPrincipal?: string;

  // An annual nominal rate, in percent. Bounded to 100 like every other rate on
  // this surface: the column is Decimal(9,4) and a loan above 100 % a year is a
  // typo far more often than it is a loan.
  @IsOptional()
  @DecimalString(PERCENT)
  loanRatePct?: string;

  @IsOptional()
  @IsInt(says('account.loanTermMonthsNotNumber'))
  @Min(1, saysLimit('account.loanTermMonthsTooSmall'))
  @Max(LOAN_TERM_MAX_MONTHS, saysLimit('account.loanTermMonthsTooLarge'))
  loanTermMonths?: number;

  // Links a financing loan to the property it funds (set on the loan account).
  @IsOptional()
  @IsString(says('account.linkedAccountIdNotText'))
  @MaxLength(40, saysLimit('account.linkedAccountIdTooLong'))
  linkedAccountId?: string;

  // Rich real-estate sheet (free-form JSON; validated/typed on the client).
  @IsOptional()
  @IsObject(says('account.detailsNotObject'))
  details?: Record<string, unknown>;
}

/** A dated balance: signed, because a loan outstanding and a debt both live here. */
export class AddBalanceDto {
  @DecimalString(AMOUNT)
  balance!: string;

  /**
   * The day the balance is stated for, and a day only: the same `ISO_DAY` shape
   * `PatchBalanceDto` below holds the correction to.
   *
   * An instant is a day of drift dressed as a success. The row is keyed on (account, day)
   * and the service reaches that day with `startOfUtcDay`, so an instant just after
   * midnight in Paris is stored on the previous day and overwrites whatever real balance
   * it held. Truncating on the server's own zone would move the guess rather than remove
   * it: the caller's offset is the one thing the body does not carry.
   *
   * So an instant is a 400 that says what shape to send. This is the /v1 surface as well
   * as the app's, and the documentation site's REST API reference prints the constraint
   * for a key holder outside this repository.
   */
  @IsOptional()
  @StatableDay('balance.dateFormat')
  date?: string;
}

/**
 * Correcting a line already entered. With `forbidNonWhitelisted` on the pipe these fields
 * are the whole of what this route can reach; anything else is refused by name.
 *
 * Amounts and quantities travel as decimal strings, like every other write surface: a
 * quantity read through a float loses its last digits exactly where a crypto line keeps
 * them. An absent key leaves the column alone, and `null` clears the four fields allowed
 * to be empty. It is refused on `quantity`, because a held line without one is not a
 * line; on `worthless` it lands as a no-op, since the service reads only `true` and
 * `false` and the declaration is taken back with `false`.
 */
export class PatchHoldingDto {
  // `@ValidateIf` rather than `@IsOptional`, which skips every validator on `null` as
  // well as on an absent key. That let `{"quantity": null}` through to the service,
  // where `new Decimal(null)` threw and the caller was answered 500 for what is plainly
  // a bad request. This runs the pattern whenever the key is present, so `null` is the
  // 400 it always should have been.
  @ValidateIf((o: PatchHoldingDto) => o.quantity !== undefined)
  @DecimalString(QUANTITY)
  quantity?: string;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  costBasis?: string | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  feesTotal?: string | null;

  // A property of the fund rather than of the line, and stored on the asset. Kept on
  // this route all the same: the reader corrects a line, not a data model.
  @IsOptional()
  @DecimalString(PERCENT)
  ter?: string | null;

  /**
   * Declare the line worth nothing, or take the declaration back. A boolean and not
   * a date: the reader states a fact about today, and the day it was stated is the
   * server's to record. Absent leaves the state alone, so a form that only corrects
   * a quantity never undeclares a dead line by omission.
   */
  @IsOptional()
  @IsBoolean(says('holding.worthlessNotBoolean'))
  worthless?: boolean;

  /**
   * The day the line entered the portfolio, which is where its rebuilt history may begin.
   * Only the reader knows it, and the server has no way to guess it. `null` takes the
   * statement back, and the history falls back to the day the line was created.
   */
  @IsOptional()
  @Matches(ISO_DAY, says('holding.entryDateFormat'))
  entryDate?: string | null;
}

/** Correcting a manual balance: its amount, its date, what the step to it was, or all three. */
export class PatchBalanceDto {
  @IsOptional()
  @DecimalString(AMOUNT)
  balance?: string;

  // The same rule as `AddBalanceDto` above, because it is the same column: a route that
  // only corrected a day would otherwise be the door the year 2999 came back through.
  @IsOptional()
  @StatableDay('balance.dateFormat')
  date?: string;

  /**
   * What the reader says the step from the previous balance to this one was, and `null` to
   * take that back: the state it returns to, nobody has said, is one this column holds.
   *
   * `@ValidateIf` and not `@IsOptional`, which skips its validators on `null` as well and
   * would let any string through under that name.
   */
  @ValidateIf((o: PatchBalanceDto) => o.changeKind !== undefined && o.changeKind !== null)
  @IsIn(BALANCE_CHANGE_KINDS, saysLimit('balance.changeKindUnknown'))
  changeKind?: BalanceChangeKind | null;
}

// A crypto holding added by ticker (e.g. SOL, ADA), priced via Yahoo `<SYMBOL>-EUR`.
export class AddCryptoHoldingDto {
  @IsString(says('holding.symbolNotText'))
  @MinLength(1, saysLimit('holding.symbolTooShort'))
  @MaxLength(20, saysLimit('holding.symbolTooLong'))
  symbol!: string;

  @DecimalString(QUANTITY)
  quantity!: string;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  costBasis?: string;

  // Optional, like everywhere this field appears: an add flow that does not offer it
  // keeps working, and the rebuilt history then begins the day the line was created.
  @IsOptional()
  @Matches(ISO_DAY, says('holding.entryDateFormat'))
  entryDate?: string;
}

export class AddHoldingDto {
  @IsString(says('holding.isinNotText'))
  @MinLength(12, saysLimit('holding.isinTooShort'))
  @MaxLength(12, saysLimit('holding.isinTooLong'))
  isin!: string;

  @DecimalString(QUANTITY)
  quantity!: string;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  costBasis?: string;

  // Informational total of acquisition fees (courtage). Does not affect valuation or gain for now.
  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  feesTotal?: string;

  // Fund ongoing charges (TER), annual percentage. Optional.
  @IsOptional()
  @DecimalString(PERCENT)
  ter?: string;

  // The day the line entered the portfolio. Optional: without it the rebuilt history
  // begins the day the line was created, which is right for a line entered as it was
  // bought and is what a caller that never heard of this field keeps getting.
  @IsOptional()
  @Matches(ISO_DAY, says('holding.entryDateFormat'))
  entryDate?: string;

  /**
   * Which purchase this is, among the ones this account already carries with the same
   * entry day, quantity, cost and fees. 1 by default, and read by the key surface alone.
   *
   * The same device as the rank `batchDedupKeys` gives the identical lines of one import:
   * a fingerprint names a purchase, and the rank is what tells a second real purchase
   * from the same call arriving twice. A reader splitting an order into two identical
   * lots on one day declares the second with a 2, and that call stays as replayable as
   * any other, because the account then already carries 2 of them.
   */
  @IsOptional()
  @IsNumber({}, says('holding.occurrenceNotNumber'))
  @Min(1, saysLimit('holding.occurrenceTooSmall'))
  occurrence?: number;
}
