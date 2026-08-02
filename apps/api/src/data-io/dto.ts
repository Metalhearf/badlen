import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { BACKUP_PASSPHRASE_MAX, BACKUP_PASSPHRASE_MIN } from '../crypto/backup-crypto.service';

/**
 * What `POST /data/export` takes.
 *
 * The passphrase is optional and that is the decision, not a convenience: with none the
 * file stays the readable, hand-editable JSON it advertises and carries no secret; with
 * one it additionally carries the wallet addresses and the provider keys, and the whole
 * file goes behind that passphrase.
 */
export class ExportRequestDto {
  @IsOptional()
  @IsIn(['personal', 'full'])
  scope?: 'personal' | 'full';

  @IsOptional()
  @IsString()
  @MinLength(BACKUP_PASSPHRASE_MIN)
  @MaxLength(BACKUP_PASSPHRASE_MAX)
  passphrase?: string;
}

/**
 * What `DELETE /data/financial` takes, and it is the same field `DELETE /auth/me`
 * takes: the password, because the act is not undoable and the threat is an
 * unattended browser. Shaped like DeleteAccountDto rather than like something new,
 * since the two gestures differ in what they destroy and not in how they are proved.
 */
export class WipeFinancialDataDto {
  @IsString()
  password!: string;
}
