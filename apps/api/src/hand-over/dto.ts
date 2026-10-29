import { ArrayMaxSize, IsBoolean, IsString, MaxLength } from 'class-validator';
import { HAND_OVER_FIELD_MAX } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';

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
