import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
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
}

export class AddBalanceDto {
  @IsNumber()
  balance!: number;

  @IsOptional()
  @IsISO8601()
  date?: string;
}
