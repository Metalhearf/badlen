import {
  ArrayMaxSize,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { HAND_OVER_FIELD_MAX, RELAY_SILENCE_DAYS } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';
import { SecondFactorDto } from '../auth/dto';

const MAX_EXCLUDED = 1000;

/** The whole letter, written at once: what the reader typed and which accounts it leaves out. */
export class HandOverDto {
  @IsString(says('handOver.fieldNotText'))
  @MaxLength(HAND_OVER_FIELD_MAX, saysLimit('handOver.fieldTooLong'))
  note!: string;

  @IsString(says('handOver.fieldNotText'))
  @MaxLength(HAND_OVER_FIELD_MAX, saysLimit('handOver.fieldTooLong'))
  contacts!: string;

  @IsString(says('handOver.fieldNotText'))
  @MaxLength(HAND_OVER_FIELD_MAX, saysLimit('handOver.fieldTooLong'))
  papers!: string;

  @IsString(says('handOver.fieldNotText'))
  @MaxLength(HAND_OVER_FIELD_MAX, saysLimit('handOver.fieldTooLong'))
  untracked!: string;

  @IsBoolean(says('handOver.showAmountsNotBoolean'))
  showAmounts!: boolean;

  @IsString({ ...says('handOver.excludedNotText'), each: true })
  @ArrayMaxSize(MAX_EXCLUDED, saysLimit('handOver.excludedTooMany'))
  excluded!: string[];
}

/** Who receives the letter, and whether an opening code seals it; proved like an erasure. */
export class RelayDto extends SecondFactorDto {
  @IsString(says('relay.nameNotText'))
  @IsNotEmpty(says('relay.nameEmpty'))
  @MaxLength(120, saysLimit('relay.nameTooLong'))
  relativeName!: string;

  @IsEmail({}, says('relay.emailInvalid'))
  relativeEmail!: string;

  @IsBoolean(says('relay.useCodeNotBoolean'))
  useCode!: boolean;

  @IsBoolean(says('relay.withExportNotBoolean'))
  withExport!: boolean;

  @IsIn(RELAY_SILENCE_DAYS, saysLimit('relay.silenceDaysInvalid'))
  silenceDays!: number;

  @IsString(says('backup.wipePasswordNotText'))
  password!: string;
}

export class StopRelayDto extends SecondFactorDto {
  @IsString(says('backup.wipePasswordNotText'))
  password!: string;
}

/** The opening code shown again for its paper, or a new one drawn in its place. */
export class OpeningCodeDto extends StopRelayDto {
  @IsBoolean(says('relay.renewNotBoolean'))
  renew!: boolean;
}

/** A link mailed by the relay, carried in a body so it stays out of the access log. */
export class RelayLinkDto {
  @IsString(says('relay.tokenNotText'))
  @MaxLength(200, saysLimit('auth.resetTokenTooLong'))
  token!: string;
}

export class DossierDto extends RelayLinkDto {
  @IsOptional()
  @IsString(says('relay.codeNotText'))
  @MaxLength(64, saysLimit('auth.recoveryCodeTooLong'))
  code?: string;
}
