import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { BACKUP_PASSPHRASE_MAX, BACKUP_PASSPHRASE_MIN } from '../crypto/backup-crypto.service';
import { EXPORT_SCOPES, type ExportScope } from './data-io.service';
import { IsPasswordProof, SecondFactorDto } from '../auth/dto';
import { says, saysLimit } from '../common/dto-message';

/**
 * What `POST /data/export` takes. Without a passphrase the file stays readable JSON and
 * carries no provider API key; with one it carries those keys, sealed. Wallet addresses
 * are in both: they are not credentials.
 */
export class ExportRequestDto extends SecondFactorDto {
  // The same list the GET checks, so the two doors of one export accept the same words.
  @IsOptional()
  @IsIn(EXPORT_SCOPES as readonly string[], saysLimit('backup.scopeUnknown'))
  scope?: ExportScope;

  @IsOptional()
  @IsString(says('backup.passphraseNotText'))
  @MinLength(BACKUP_PASSPHRASE_MIN, saysLimit('backup.passphraseTooShort'))
  @MaxLength(BACKUP_PASSPHRASE_MAX, saysLimit('backup.passphraseTooLong'))
  passphrase?: string;

  // Asked only beside a passphrase, since only the sealed file carries the provider keys.
  @IsOptional()
  @IsPasswordProof()
  password?: string;
}

/**
 * What `DELETE /data/financial` takes: the same proof `DELETE /auth/me` asks, the password
 * and the second factor when the account has one.
 */
export class WipeFinancialDataDto extends SecondFactorDto {
  @IsString(says('backup.wipePasswordNotText'))
  password!: string;
}
