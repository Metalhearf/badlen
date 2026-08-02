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
import { ACCOUNT_TYPES, type AccountType } from '@badlen/shared';
import {
  AMOUNT,
  DecimalInput,
  ISO_DAY,
  PERCENT,
  POSITIVE_AMOUNT,
  QUANTITY,
} from '../common/decimal-input';

export class CreateAccountDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsIn(ACCOUNT_TYPES)
  type!: AccountType;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  institution?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  // For crypto_wallet accounts.
  @IsOptional()
  @IsIn(['BTC', 'ETH'])
  chain?: 'BTC' | 'ETH';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  address?: string;
}

export class PatchAccountDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  institution?: string;

  @IsOptional()
  @IsBoolean()
  archived?: boolean;

  @IsOptional()
  @DecimalInput(POSITIVE_AMOUNT)
  costBasis?: string;

  // Opening / first-payment date (empty string clears it). Drives tax maturity.
  @IsOptional()
  @IsString()
  openedAt?: string;

  // Real-estate metadata (empty string clears the text fields).
  @IsOptional()
  @IsString()
  @MaxLength(40)
  realEstateKind?: string;

  @IsOptional()
  @IsNumber()
  areaSqm?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;

  @IsOptional()
  @IsNumber()
  builtYear?: number;

  // Loan terms (for `loan` accounts): drive the amortization schedule.
  @IsOptional()
  @DecimalInput(POSITIVE_AMOUNT)
  loanOriginalPrincipal?: string;

  // An annual nominal rate, in percent. Bounded to 100 like every other rate on
  // this surface: the column is Decimal(9,4) and a loan above 100 % a year is a
  // typo far more often than it is a loan.
  @IsOptional()
  @DecimalInput(PERCENT)
  loanRatePct?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  loanTermMonths?: number;

  // Links a financing loan to the property it funds (set on the loan account).
  @IsOptional()
  @IsString()
  @MaxLength(40)
  linkedAccountId?: string;

  // Rich real-estate sheet (free-form JSON; validated/typed on the client).
  @IsOptional()
  @IsObject()
  details?: Record<string, unknown>;
}

/** A dated balance: signed, because a loan outstanding and a debt both live here. */
export class AddBalanceDto {
  @DecimalInput(AMOUNT)
  balance!: string;

  @IsOptional()
  @IsISO8601()
  date?: string;
}

/**
 * Correcting a line already entered: a quantity, an amount invested, fees, a TER, the
 * declaration that the line is worth nothing, and the day it entered the portfolio.
 * Six fields, and with `forbidNonWhitelisted` on the pipe they are the whole of what
 * this route can reach: anything else in the body is refused by name with a 400.
 *
 * Amounts and quantities travel as decimal strings, like the transaction routes do and
 * for the same reason: this is the surface a person types into, and a quantity read
 * through a float loses its last digits exactly where a crypto line keeps them. Every
 * field is optional, and an absent key leaves the column alone. `null` clears the four
 * fields that are allowed to be empty (`costBasis`, `feesTotal`, `ter`, `entryDate`);
 * it is refused on `quantity`, because a held line without a quantity is not a line,
 * which is the same reason a quantity of zero is refused in the service. On `worthless`
 * it is neither cleared nor refused: the service reads only `true` and `false`, so a
 * null lands as a no-op and the declaration is taken back with `false` alone.
 *
 * Unlike the fields above that carry `@DecimalInput` (the two add routes, the balance,
 * and the account's own three), these refuse a JSON number outright rather than
 * accepting it and spelling it out: no caller of theirs ever sent one, so there is
 * nothing to keep working, and a caller who sends a float to a repair is asking for the
 * very thing being repaired.
 */
export class PatchHoldingDto {
  // `@ValidateIf` rather than `@IsOptional`, which skips every validator on `null` as
  // well as on an absent key. That let `{"quantity": null}` through to the service,
  // where `new Decimal(null)` threw and the caller was answered 500 for what is plainly
  // a bad request. This runs the pattern whenever the key is present, so `null` is the
  // 400 it always should have been.
  @ValidateIf((o: PatchHoldingDto) => o.quantity !== undefined)
  @Matches(QUANTITY)
  quantity?: string;

  @IsOptional()
  @Matches(POSITIVE_AMOUNT)
  costBasis?: string | null;

  @IsOptional()
  @Matches(POSITIVE_AMOUNT)
  feesTotal?: string | null;

  // A property of the fund rather than of the line, and stored on the asset. Kept on
  // this route all the same: the reader corrects a line, not a data model.
  @IsOptional()
  @Matches(PERCENT)
  ter?: string | null;

  /**
   * Declare the line worth nothing, or take the declaration back. A boolean and not
   * a date: the reader states a fact about today, and the day it was stated is the
   * server's to record. Absent leaves the state alone, so a form that only corrects
   * a quantity never undeclares a dead line by omission.
   */
  @IsOptional()
  @IsBoolean()
  worthless?: boolean;

  /**
   * The day the line entered the portfolio, which is where its rebuilt history is
   * allowed to begin. A date and not a boolean, unlike `worthless` just above: this
   * one is a fact about the past that only the reader knows, and the server has no
   * way to guess it. `null` takes the statement back, and the history falls back to
   * the day the line was created.
   */
  @IsOptional()
  @Matches(ISO_DAY)
  entryDate?: string | null;
}

/** Correcting a manual balance: its amount, its date, or both. */
export class PatchBalanceDto {
  @IsOptional()
  @Matches(AMOUNT)
  balance?: string;

  @IsOptional()
  @Matches(ISO_DAY)
  date?: string;
}

// A crypto holding added by ticker (e.g. SOL, ADA), priced via Yahoo `<SYMBOL>-EUR`.
export class AddCryptoHoldingDto {
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  symbol!: string;

  @DecimalInput(QUANTITY)
  quantity!: string;

  @IsOptional()
  @DecimalInput(POSITIVE_AMOUNT)
  costBasis?: string;

  // Optional, like everywhere this field appears: an add flow that does not offer it
  // keeps working, and the rebuilt history then begins the day the line was created.
  @IsOptional()
  @Matches(ISO_DAY)
  entryDate?: string;
}

export class AddHoldingDto {
  @IsString()
  @MinLength(12)
  @MaxLength(12)
  isin!: string;

  @DecimalInput(QUANTITY)
  quantity!: string;

  @IsOptional()
  @DecimalInput(POSITIVE_AMOUNT)
  costBasis?: string;

  // Informational total of acquisition fees (courtage). Does not affect valuation or gain for now.
  @IsOptional()
  @DecimalInput(POSITIVE_AMOUNT)
  feesTotal?: string;

  // Fund ongoing charges (TER), annual percentage. Optional.
  @IsOptional()
  @DecimalInput(PERCENT)
  ter?: string;

  // The day the line entered the portfolio. Optional: without it the rebuilt history
  // begins the day the line was created, which is right for a line entered as it was
  // bought and is what a caller that never heard of this field keeps getting.
  @IsOptional()
  @Matches(ISO_DAY)
  entryDate?: string;
}
