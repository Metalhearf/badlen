import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  ACCOUNT_TYPES,
  BALANCE_CHANGE_KINDS,
  type AccountType,
  type BalanceChangeKind,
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
import { says, saysLimit } from '../common/dto-message';

export class CreateAccountDto {
  @IsString(says('account.nameNotText'))
  @MinLength(1, saysLimit('account.nameTooShort'))
  @MaxLength(80, saysLimit('account.nameTooLong'))
  name!: string;

  @IsIn(ACCOUNT_TYPES, saysLimit('account.typeUnknown'))
  type!: AccountType;

  @IsOptional()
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
}

export class PatchAccountDto {
  @IsOptional()
  @IsString(says('account.nameNotText'))
  @MinLength(1, saysLimit('account.nameTooShort'))
  @MaxLength(80, saysLimit('account.nameTooLong'))
  name?: string;

  @IsOptional()
  @IsString(says('account.institutionNotText'))
  @MaxLength(80, saysLimit('account.institutionTooLong'))
  institution?: string;

  /**
   * The account's IBAN, and the BIC of the bank holding it. Both optional, both cleared
   * by an empty string like every other text field on this route.
   *
   * Checked rather than merely bounded, by the shared validators the web form runs
   * before it posts. An IBAN carries its own mod-97 checksum, and a stored one that
   * fails it is a typo the reader will only find out about when a transfer goes
   * missing; a BIC has no checksum, so its shape is all there is to hold it to.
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

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  costBasis?: string;

  /**
   * What the reader says they have paid into this envelope since it was opened, against
   * the ceiling its type carries (`contributionCapEur` in packages/shared). Empty string
   * clears it, which puts the screen back to saying it does not know.
   *
   * Not the value of the account and not derived from anything stored: the ceiling is on
   * the payments, and no order and no operation here is one. Accepted on any account
   * rather than on `pea` alone, because the column is a fact the reader stated and
   * refusing to store it would make the answer depend on the type at write time -- a
   * reader who mistyped the type of their plan would silently lose the figure. Which
   * accounts have a ceiling to read it against is decided where it is drawn.
   */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  contributions?: string;

  /**
   * What the reader declares their platform takes for holding this account: a flat amount
   * per year, and a flat amount taken on each operation. Both in euros, both optional and
   * independent of each other, and an empty string clears either one -- which puts the
   * fees page back to saying it was not told, not to saying the fee is zero.
   *
   * No bareme is validated against and none is suggested: any positive amount is accepted
   * because these figures are read off a statement this application has never seen. The
   * only thing held is the shape every amount on this surface is held to.
   *
   * Accepted on any account rather than on the securities ones alone, on the same argument
   * `contributions` above makes: the column is a fact the reader stated, and a bank that
   * bills its checking account per operation is charging exactly what this field is for.
   */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  platformFeeAnnual?: string;

  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  platformFeePerOperation?: string;

  // Opening / first-payment date (empty string clears it). Drives tax maturity.
  @IsOptional()
  @IsString(says('account.openedAtNotText'))
  openedAt?: string;

  // Real-estate metadata (empty string clears the text fields).
  @IsOptional()
  @IsString(says('account.realEstateKindNotText'))
  @MaxLength(40, saysLimit('account.realEstateKindTooLong'))
  realEstateKind?: string;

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
  @IsNumber({}, says('account.loanTermMonthsNotNumber'))
  @Min(1, saysLimit('account.loanTermMonthsTooSmall'))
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

  @IsOptional()
  @IsISO8601({}, says('balance.dateNotIso'))
  date?: string;
}

/**
 * Correcting a line already entered: a quantity, an amount invested, fees, a TER, the
 * declaration that the line is worth nothing, and the day it entered the portfolio.
 * Six fields, and with `forbidNonWhitelisted` on the pipe they are the whole of what
 * this route can reach: anything else in the body is refused by name with a 400.
 *
 * Amounts and quantities travel as decimal strings, like every other write surface, and
 * for the same reason: this is what a person types into, and a quantity read through a
 * float loses its last digits exactly where a crypto line keeps them. Every field is
 * optional, and an absent key leaves the column alone. `null` clears the four fields
 * that are allowed to be empty (`costBasis`, `feesTotal`, `ter`, `entryDate`); it is
 * refused on `quantity`, because a held line without a quantity is not a line, which is
 * the same reason a quantity of zero is refused in the service. On `worthless` it is
 * neither cleared nor refused: the service reads only `true` and `false`, so a null
 * lands as a no-op and the declaration is taken back with `false` alone.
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
   * The day the line entered the portfolio, which is where its rebuilt history is
   * allowed to begin. A date and not a boolean, unlike `worthless` just above: this
   * one is a fact about the past that only the reader knows, and the server has no
   * way to guess it. `null` takes the statement back, and the history falls back to
   * the day the line was created.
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

  @IsOptional()
  @Matches(ISO_DAY, says('balance.dateFormat'))
  date?: string;

  /**
   * What the reader says the step from the previous balance to this one was, and `null`
   * to take that back: an answer given by mistake has to be removable, and the state it
   * returns to -- nobody has said -- is one this column can hold.
   *
   * `@ValidateIf` and not `@IsOptional`, which skips its validators on `null` as well as
   * on an absent key and would have let any string through under that name. Here the key
   * being present is what runs the check, and `null` is allowed on purpose rather than by
   * omission.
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
}
