import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { BACKUP_PASSPHRASE_MAX, BACKUP_PASSPHRASE_MIN } from '../crypto/backup-crypto.service';
import { EXPORT_SCOPES, type ExportScope } from './data-io.service';
import { SecondFactorDto } from '../auth/dto';
import { says, saysLimit } from '../common/dto-message';

/**
 * What `POST /data/export` takes.
 *
 * The passphrase is optional and that is the decision, not a convenience: with none the
 * file stays the readable, hand-editable JSON it advertises and carries no provider API
 * key; with one it additionally carries those keys, and the whole file goes behind that
 * passphrase.
 *
 * Not the wallet addresses, which both files carry either way: they are not credentials,
 * they sit in the clear on `Account.connectorMeta`, and saying otherwise here is what put
 * "does not contain: your wallet addresses" on the export screen.
 */
export class ExportRequestDto {
  // Against the same list the GET's own check reads, so the two doors of one export
  // cannot come to accept different words. `saysLimit` renders the refusal from this very
  // constraint, which is what keeps the sentence naming the set that is really accepted.
  @IsOptional()
  @IsIn(EXPORT_SCOPES as readonly string[], saysLimit('backup.scopeUnknown'))
  scope?: ExportScope;

  @IsOptional()
  @IsString(says('backup.passphraseNotText'))
  @MinLength(BACKUP_PASSPHRASE_MIN, saysLimit('backup.passphraseTooShort'))
  @MaxLength(BACKUP_PASSPHRASE_MAX, saysLimit('backup.passphraseTooLong'))
  passphrase?: string;
}

/**
 * What `DELETE /data/financial` takes, and it is the same set of fields `DELETE /auth/me`
 * takes: the password, because the act is not undoable and the threat is an
 * unattended browser, and the second factor beside it when the account carries one.
 * It extends the same base class rather than restating it, since the two gestures differ
 * in what they destroy and not in how they are proved.
 */
export class WipeFinancialDataDto extends SecondFactorDto {
  @IsString(says('backup.wipePasswordNotText'))
  password!: string;
}
