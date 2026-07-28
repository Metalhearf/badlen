import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ACCOUNT_TYPES, type AccountType } from '@badlen/shared';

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
  @IsNumber()
  costBasis?: number;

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
  @IsNumber()
  @Min(0)
  loanOriginalPrincipal?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  loanRatePct?: number;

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

export class AddBalanceDto {
  @IsNumber()
  balance!: number;

  @IsOptional()
  @IsISO8601()
  date?: string;
}

// A crypto holding added by ticker (e.g. SOL, ADA), priced via Yahoo `<SYMBOL>-EUR`.
export class AddCryptoHoldingDto {
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  symbol!: string;

  @IsNumber()
  @Min(0)
  quantity!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costBasis?: number;
}

export class AddHoldingDto {
  @IsString()
  @MinLength(12)
  @MaxLength(12)
  isin!: string;

  @IsNumber()
  quantity!: number;

  @IsOptional()
  @IsNumber()
  costBasis?: number;

  // Informational total of acquisition fees (courtage). Does not affect valuation or gain for now.
  @IsOptional()
  @IsNumber()
  @Min(0)
  feesTotal?: number;

  // Fund ongoing charges (TER), annual percentage. Optional.
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  ter?: number;
}

export class SetTerDto {
  // null clears the TER; a number sets it.
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  ter?: number | null;
}
