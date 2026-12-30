import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { SHARE_CHARTS, SHARE_DAYS, SHARE_MODES } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';
import { IsPasswordProof } from '../auth/dto';

/** A link outlives the session that made it, so making one takes the password. */
export class CreateShareLinkDto {
  @IsPasswordProof()
  password!: string;

  @IsString(says('shareLink.noteNotText'))
  @IsNotEmpty(says('shareLink.noteEmpty'))
  @MaxLength(120, saysLimit('shareLink.noteTooLong'))
  note!: string;

  @IsArray(says('shareLink.chartsInvalid'))
  @ArrayNotEmpty(says('shareLink.chartsInvalid'))
  @ArrayUnique(undefined, says('shareLink.chartsInvalid'))
  @IsIn(SHARE_CHARTS, saysLimit('shareLink.chartUnknown', { each: true }))
  charts!: string[];

  @IsIn(SHARE_MODES, saysLimit('shareLink.modeInvalid'))
  mode!: string;

  @IsIn(SHARE_DAYS, saysLimit('shareLink.daysInvalid'))
  days!: number;

  @IsBoolean(says('shareLink.useCodeNotBoolean'))
  useCode!: boolean;
}

/** The token rides in a body, after the # of the address, so it stays out of every log. */
export class ViewShareLinkDto {
  @IsString(says('shareLink.tokenNotText'))
  @MaxLength(200, saysLimit('shareLink.tokenTooLong'))
  token!: string;

  @IsOptional()
  @IsString(says('shareLink.codeNotText'))
  @MaxLength(64, saysLimit('shareLink.codeTooLong'))
  code?: string;
}
