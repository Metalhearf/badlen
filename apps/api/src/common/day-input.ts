import { registerDecorator, type ValidationOptions } from 'class-validator';
import { EARLIEST_STATED_DAY, isRealDay, isStatableDay, latestStatableDay } from '@badlen/shared';
import { ISO_DAY } from './decimal-input';
import { msg, msgWith, type MessageKey } from './errors';

/**
 * A day a figure may be stated for: the `ISO_DAY` shape, a day the calendar has, and a
 * day inside the window `isStatableDay` draws.
 *
 * `@Matches(ISO_DAY)` alone lets 31 February through (`new Date` moves it to 3 March in
 * silence), and a balance dated 2999 would stay the account's newest for ever. Each of
 * the three answers with its own sentence.
 */
export function StatableDay(shape: MessageKey, options?: ValidationOptions): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'statableDay',
      target: target.constructor,
      propertyName: property as string,
      options: {
        // A function: `msg` reads the language of the request being served.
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

/**
 * A day the calendar has, with no window: a filter's end may lie past tomorrow. `2026-13-45`
 * passed `ISO_DAY` and reached Prisma as an Invalid Date.
 */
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
