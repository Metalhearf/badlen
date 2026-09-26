import type { ValidationArguments, ValidationOptions } from 'class-validator';
import { msg, msgWith, type MessageKey, type ParameterizedKey } from './errors';

/**
 * A schema refusal in the reader's language.
 *
 * class-validator renders its own message in English, and a schema refusal lands
 * verbatim in the banner above the fields, so every validating decorator here carries one
 * of the options below and the sentence lives in `errors.ts` with every other sentence
 * the API says.
 *
 * They take a function rather than a string because class-validator calls it while the
 * request is being served, and `msg()` then reads the locale the middleware resolved. A
 * plain string would be frozen at import time.
 */

/** Options a decorator may need beside the message. `each` applies it per array item. */
interface Extra {
  each?: boolean;
}

/** A sentence nothing in the decorator parameterizes. */
export function says(key: MessageKey, extra?: Extra): ValidationOptions {
  return { message: () => msg(key), ...extra };
}

/**
 * A sentence that quotes the threshold, taken from the decorator that refused, so a
 * `@MaxLength(80)` grown to 120 cannot keep a sentence saying eighty. A message quoting a
 * bound nobody enforces is worse than an English one, because a reader who obeys it is
 * still refused.
 *
 * `@IsIn` lands here too, its constraint being the accepted set rather than a bound.
 */
export function saysLimit(key: ParameterizedKey, extra?: Extra): ValidationOptions {
  return {
    message: (args: ValidationArguments) => msgWith(key, readConstraint(args.constraints)),
    ...extra,
  };
}

/**
 * A sentence quoting a figure the decorator cannot hand over: `@Matches` carries a
 * pattern rather than a bound, so the caller passes the figure. To keep `saysLimit`'s
 * guarantee, what it passes must be the named constant the pattern was built from and
 * never a literal; `dto-message.test.ts` fails the suite on a typed figure.
 */
export function saysAbout(
  key: ParameterizedKey,
  value: string | readonly string[],
): ValidationOptions {
  return { message: () => msgWith(key, value) };
}

/**
 * The decorator's own arguments, as the sentence quotes them. One bound is one figure
 * (`@MaxLength(80)`), two are two (`@Length(3, 30)`), and an accepted set is the list
 * comma-separated, which is how both languages read it.
 */
function readConstraint(constraints: unknown[]): string | string[] {
  if (constraints.length > 1) return constraints.map(String);
  const only = constraints[0];
  return Array.isArray(only) ? only.map(String).join(', ') : String(only);
}
