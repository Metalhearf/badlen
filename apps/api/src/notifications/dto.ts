import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { says, saysLimit } from '../common/dto-message';
import { CHANNELS, TARGET_MAX, THRESHOLD_MAX } from './settings';

class EventsDto {
  @IsBoolean(says('notifications.flagNotBoolean')) bank!: boolean;
  @IsBoolean(says('notifications.flagNotBoolean')) sync!: boolean;
  @IsBoolean(says('notifications.flagNotBoolean')) low!: boolean;
  @IsBoolean(says('notifications.flagNotBoolean')) price!: boolean;
  @IsBoolean(says('notifications.flagNotBoolean')) big!: boolean;
  @IsBoolean(says('notifications.flagNotBoolean')) month!: boolean;
}

/** The whole tab, saved at once. */
export class NotificationsDto {
  @IsBoolean(says('notifications.flagNotBoolean'))
  active!: boolean;

  @IsIn(CHANNELS, says('notifications.channelUnknown'))
  channel!: (typeof CHANNELS)[number];

  @IsString(says('notifications.targetNotText'))
  @MaxLength(TARGET_MAX, saysLimit('notifications.targetTooLong'))
  target!: string;

  @IsBoolean(says('notifications.flagNotBoolean'))
  amounts!: boolean;

  @ValidateNested()
  @Type(() => EventsDto)
  events!: EventsDto;

  @IsNumber({ allowNaN: false, allowInfinity: false }, says('notifications.thresholdNotNumber'))
  @Min(0, saysLimit('notifications.thresholdRange'))
  @Max(THRESHOLD_MAX, saysLimit('notifications.thresholdRange'))
  lowBalance!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false }, says('notifications.thresholdNotNumber'))
  @Min(0, saysLimit('notifications.thresholdRange'))
  @Max(THRESHOLD_MAX, saysLimit('notifications.thresholdRange'))
  bigExpense!: number;
}

/** What a test sends: the form as it stands, saved or not. */
export class NotificationsTestDto {
  @IsIn(CHANNELS, says('notifications.channelUnknown'))
  channel!: (typeof CHANNELS)[number];

  @IsString(says('notifications.targetNotText'))
  @MaxLength(TARGET_MAX, saysLimit('notifications.targetTooLong'))
  target!: string;
}
