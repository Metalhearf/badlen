import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { says, saysLimit } from '../common/dto-message';
import { DecimalString, LOT_DECIMAL } from '../common/decimal-input';
import { StatableDay } from '../common/day-input';

/** Partial update: the panel sends only the toggle that moved. */
export class AdminSettingsDto {
  @IsOptional()
  @IsBoolean(says('admin.registrationEnabledNotBoolean'))
  registrationEnabled?: boolean;

  @IsOptional()
  @IsBoolean(says('admin.bankSyncEnabledNotBoolean'))
  bankSyncEnabled?: boolean;
}

export class UserRoleDto {
  @IsIn(['admin', 'user'], saysLimit('admin.roleUnknown'))
  role!: 'admin' | 'user';
}

/** One security of "Prices and sources", by the key its line carries. */
export class QuoteKeyDto {
  @IsString(says('quotes.keyNotText'))
  @MaxLength(200, saysLimit('quotes.keyTooLong'))
  key!: string;
}

/** The Yahoo symbol, place suffix included, an ISIN is quoted by; null for none. */
export class QuoteSymbolDto extends QuoteKeyDto {
  @ValidateIf((o: QuoteSymbolDto) => o.symbol !== null)
  @Matches(/^[A-Za-z0-9.^=-]{1,24}$/, says('quotes.symbolFormat'))
  symbol!: string | null;
}

/** A dated price, in euros, for a security no source prices. */
export class QuotePriceDto extends QuoteKeyDto {
  @StatableDay('quotes.dateFormat')
  date!: string;

  @DecimalString(LOT_DECIMAL)
  price!: string;
}
