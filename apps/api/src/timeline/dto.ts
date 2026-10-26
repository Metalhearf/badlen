import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import {
  DATE_PRECISIONS,
  LIFE_EVENT_NOTE_MAX,
  LIFE_EVENT_TYPE_KEYS,
  type DatePrecision,
  type LifeEventType,
} from '@badlen/shared';
import { ISO_DAY } from '../common/decimal-input';
import { says, saysLimit } from '../common/dto-message';

/** A fact of the reader's life, as they state it. The service checks the calendar. */
export class LifeEventDto {
  @IsString(says('lifeEvent.typeNotText'))
  @IsIn(LIFE_EVENT_TYPE_KEYS, saysLimit('lifeEvent.unknownType'))
  type!: LifeEventType;

  // Null clears it on a correction.
  @IsOptional()
  @IsString(says('lifeEvent.noteNotText'))
  @MaxLength(LIFE_EVENT_NOTE_MAX, saysLimit('lifeEvent.noteTooLong'))
  note?: string | null;

  @Matches(ISO_DAY, says('lifeEvent.startsOnFormat'))
  startsOn!: string;

  @IsOptional()
  @IsIn(DATE_PRECISIONS, saysLimit('lifeEvent.unknownPrecision'))
  precision?: DatePrecision;

  @IsOptional()
  @IsBoolean(says('lifeEvent.approximateNotBoolean'))
  approximate?: boolean;

  // Periods only; absent or null on a period means it is still running.
  @IsOptional()
  @Matches(ISO_DAY, says('lifeEvent.endsOnFormat'))
  endsOn?: string | null;

  @IsOptional()
  @IsIn(DATE_PRECISIONS, saysLimit('lifeEvent.unknownPrecision'))
  endPrecision?: DatePrecision | null;

  @IsOptional()
  @IsString(says('lifeEvent.accountIdNotText'))
  accountId?: string | null;

  @IsOptional()
  @IsBoolean(says('lifeEvent.onChartsNotBoolean'))
  onCharts?: boolean;
}
