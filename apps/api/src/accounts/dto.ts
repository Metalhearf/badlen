import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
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
  PERCENT,
  POSITIVE_AMOUNT,
  QUANTITY,
} from '../common/decimal-input';
import { BicString, IbanString } from '../common/bank-input';
import { StatableDay } from '../common/day-input';
import { says, saysLimit } from '../common/dto-message';

/** A real sheet is under 1 000 characters of JSON; the cap only stops a crafted one. */
export const ACCOUNT_DETAILS_MAX_LENGTH = 16_000;
export const detailsFit = (details: unknown): boolean =>
  (JSON.stringify(details) ?? '').length <= ACCOUNT_DETAILS_MAX_LENGTH;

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

  // A wallet's chain and address: both or neither.
  @IsOptional()
  @IsIn(['BTC', 'ETH'], saysLimit('account.chainUnknown'))
  chain?: 'BTC' | 'ETH';

  @IsOptional()
  @IsString(says('account.addressNotText'))
  @MaxLength(120, saysLimit('account.addressTooLong'))
  address?: string;

  /** Accepted with the creation, so a refused date writes nothing. */
  @IsOptional()
  @IsString(says('account.openedAtNotText'))
  openedAt?: string;

  /** Which regulated product a passbook is; without it, no ceiling is drawn. */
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
  @ValidateIf((o: PatchAccountDto) => o.name !== undefined)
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

  /** Checked by the web form's own validators (IBAN mod-97, BIC shape); `''` clears. */
  @IsOptional()
  @IbanString()
  iban?: string;

  @IsOptional()
  @BicString()
  bic?: string;

  @ValidateIf((o: PatchAccountDto) => o.archived !== undefined)
  @IsBoolean(says('account.archivedNotBoolean'))
  archived?: boolean;

  // The day it was really closed; `archived: true` alone closes it today.
  @IsOptional()
  @StatableDay('account.archivedAtFormat')
  archivedAt?: string;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  costBasis?: string;

  /**
   * What the reader says they paid in, against the type's ceiling (`contributionCapEur`).
   * Accepted on any type, so a mistyped plan keeps the figure. `''` clears.
   */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  contributions?: string;

  /** The platform's yearly fee, in euros or percent: writing one clears the other. */
  @IsOptional()
  @ClearableDecimalString(POSITIVE_AMOUNT)
  platformFeeAnnual?: string;

  @IsOptional()
  @ClearableDecimalString(PERCENT)
  platformFeeAnnualPct?: string;

  /** The reader's own tax rates, each independent; `''` clears back to the shared default. */
  @IsOptional()
  @ClearableDecimalString(PERCENT)
  taxSocialPct?: string;

  @IsOptional()
  @ClearableDecimalString(PERCENT)
  taxIncomePct?: string;

  @IsOptional()
  @ClearableDecimalString(PERCENT)
  taxMaturedIncomePct?: string;

  // Drives tax maturity; `''` clears it.
  @IsOptional()
  @IsString(says('account.openedAtNotText'))
  openedAt?: string;

  /** `''` clears; `null` is refused, which an optional-field decorator would let through. */
  @ValidateIf((o: PatchAccountDto) => o.realEstateKind !== undefined && o.realEstateKind !== '')
  @IsIn(REAL_ESTATE_KINDS, saysLimit('account.realEstateKindUnknown'))
  realEstateKind?: RealEstateKind | '';

  /** On the same terms as the kind above. */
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

  // Loan terms, which drive the amortization schedule.
  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  loanOriginalPrincipal?: string;

  // An annual nominal rate in percent, bounded to 100 like every rate here.
  @IsOptional()
  @DecimalString(PERCENT)
  loanRatePct?: string;

  @IsOptional()
  @IsInt(says('account.loanTermMonthsNotNumber'))
  @Min(1, saysLimit('account.loanTermMonthsTooSmall'))
  @Max(LOAN_TERM_MAX_MONTHS, saysLimit('account.loanTermMonthsTooLarge'))
  loanTermMonths?: number;

  // On a loan, the property it finances.
  @IsOptional()
  @IsString(says('account.linkedAccountIdNotText'))
  @MaxLength(40, saysLimit('account.linkedAccountIdTooLong'))
  linkedAccountId?: string;

  // Free-form real-estate sheet, typed on the client.
  @IsOptional()
  @IsObject(says('account.detailsNotObject'))
  @ValidateBy(
    {
      name: 'detailsFit',
      constraints: [ACCOUNT_DETAILS_MAX_LENGTH],
      validator: { validate: detailsFit },
    },
    saysLimit('account.detailsTooLarge'),
  )
  details?: Record<string, unknown>;
}

/** A dated balance: signed, because a loan outstanding and a debt both live here. */
export class AddBalanceDto {
  @DecimalString(AMOUNT)
  balance!: string;

  /**
   * A day, never an instant: the body carries no offset, so an instant after midnight in
   * Paris would land on the day before and overwrite its balance.
   */
  @IsOptional()
  @StatableDay('balance.dateFormat')
  date?: string;
}

/**
 * Correcting a held line. An absent key leaves its column alone; `null` clears the four
 * nullable fields, is refused on `quantity` and is a no-op on `worthless`.
 */
export class PatchHoldingDto {
  // Validated whenever the key is present, so `null` is a 400 rather than a 500.
  @ValidateIf((o: PatchHoldingDto) => o.quantity !== undefined)
  @DecimalString(QUANTITY)
  quantity?: string;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  costBasis?: string | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  feesTotal?: string | null;

  // The fund's, stored on the asset, but corrected from the line.
  @IsOptional()
  @DecimalString(PERCENT)
  ter?: string | null;

  /** Declares the line worth nothing, or takes it back; the server finds the day. */
  @IsOptional()
  @IsBoolean(says('holding.worthlessNotBoolean'))
  worthless?: boolean;

  /** Where the line's rebuilt history begins; `null` falls back to its creation day. */
  @IsOptional()
  @StatableDay('holding.entryDateFormat')
  entryDate?: string | null;
}

/** Correcting a manual balance: its amount, its date, what the step to it was, or all three. */
export class PatchBalanceDto {
  // Not `@IsOptional`, which passes a null too: `new Date(null)` is 1970-01-01.
  @ValidateIf((o: PatchBalanceDto) => o.balance !== undefined)
  @DecimalString(AMOUNT)
  balance?: string;

  // The same rule as `AddBalanceDto`: it is the same column.
  @ValidateIf((o: PatchBalanceDto) => o.date !== undefined)
  @StatableDay('balance.dateFormat')
  date?: string;

  /** What the step from the previous balance was; `null` takes it back. */
  @ValidateIf((o: PatchBalanceDto) => o.changeKind !== undefined && o.changeKind !== null)
  @IsIn(BALANCE_CHANGE_KINDS, saysLimit('balance.changeKindUnknown'))
  changeKind?: BalanceChangeKind | null;
}

// A crypto line added by ticker, priced as `<SYMBOL>-EUR`.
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

  @IsOptional()
  @StatableDay('holding.entryDateFormat')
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

  // Acquisition fees, informational: they affect neither value nor gain.
  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  feesTotal?: string;

  // The fund's ongoing charges (TER), yearly percent.
  @IsOptional()
  @DecimalString(PERCENT)
  ter?: string;

  // Without it the rebuilt history begins the day the line was created.
  @IsOptional()
  @StatableDay('holding.entryDateFormat')
  entryDate?: string;

  /**
   * Which of the identical purchases (same day, quantity, cost, fees) this is, 1 by
   * default: what tells a second real purchase from a replay. Read by the key surface only.
   */
  @IsOptional()
  @IsInt(says('holding.occurrenceNotNumber'))
  @Min(1, saysLimit('holding.occurrenceTooSmall'))
  occurrence?: number;
}
