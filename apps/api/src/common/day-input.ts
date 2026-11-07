import { registerDecorator, type ValidationOptions } from 'class-validator';
import { EARLIEST_STATED_DAY, isRealDay, isStatableDay, latestStatableDay } from '@badlen/shared';
import { ISO_DAY } from './decimal-input';
import { msg, msgWith, type MessageKey } from './errors';

/**
 * A day a figure may be stated for: shaped, on the calendar (not 31 February), and inside
 * `isStatableDay`'s window (not 2999). Each check has its own sentence.
 */
export function StatableDay(shape: MessageKey, options?: ValidationOptions): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'statableDay',
      target: target.constructor,
      propertyName: property as string,
      options: {
        message: ({ value }: { value: unknown }) => {
          if (typeof value !== 'string' || !ISO_DAY.test(value)) return msg(shape);
          if (!isRealDay(value)) return msg('date.notADay');
          return msgWith('date.outOfReach', [EARLIEST_STATED_DAY, latestStatableDay()]);
        },
        ...options,
      },
      validator: {
        validate: (value: unknown) => typeof value === 'string' && isStatableDay(value),
      },
    });
}

/** A day the calendar has, with no window: a filter's end may lie past tomorrow. */
export function RealDay(shape: MessageKey): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'realDay',
      target: target.constructor,
      propertyName: property as string,
      options: {
        message: ({ value }: { value: unknown }) =>
          typeof value === 'string' && ISO_DAY.test(value) ? msg('date.notADay') : msg(shape),
      },
      validator: { validate: (value: unknown) => typeof value === 'string' && isRealDay(value) },
    });
}
