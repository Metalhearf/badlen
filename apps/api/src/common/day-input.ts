import { registerDecorator, type ValidationOptions } from 'class-validator';
import { EARLIEST_STATED_DAY, isRealDay, isStatableDay, latestStatableDay } from '@badlen/shared';
import { ISO_DAY } from './decimal-input';
import { msg, msgWith, type MessageKey } from './errors';

/**
 * A day a figure may be stated for: the `ISO_DAY` shape, a day the calendar has, and a
 * day inside the window `isStatableDay` draws.
 *
 * `@Matches(ISO_DAY)` is only the first of the three, and the two it leaves out are the
 * two that cost. A 31 February passes the pattern and `new Date` moves it to the 3rd of
 * March in silence. And a balance dated in the year 2999 passes everything: the account
 * is valued at its newest dated balance, so that row stays the newest for ever and the
 * account shows its figure — ten euros where two thousand were posted the same minute —
 * until somebody finds the row and deletes it by hand.
 *
 * The three answer separately, because a caller told "wrong format" about `2026-02-31`
 * will send `2026-02-31` again in another notation. Which half failed is read in the
 * message rather than in a second decorator, so one field carries one rule.
 */
export function StatableDay(shape: MessageKey, options?: ValidationOptions): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'statableDay',
      target: target.constructor,
      propertyName: property as string,
      options: {
        // A function, not a string: `msg` reads the language of the request being served,
        // and a string computed here would be fixed in whatever language the module was
        // loaded in.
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
