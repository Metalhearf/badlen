import type { ValidationArguments, ValidationOptions } from 'class-validator';
import { msg, msgWith, type MessageKey, type ParameterizedKey } from './errors';

/**
 * A schema refusal in the reader's language. Every option below takes a function rather
 * than a string because class-validator calls it during the request, when `msg()` can
 * read the locale; a string would be frozen at import time.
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
 * A sentence that quotes the threshold from the decorator that refused, so a
 * `@MaxLength(80)` grown to 120 cannot keep a sentence saying eighty. `@IsIn` lands here
 * too, its constraint being the accepted set.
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

/** The decorator's arguments as the sentence quotes them; a set reads comma-separated. */
function readConstraint(constraints: unknown[]): string | string[] {
  if (constraints.length > 1) return constraints.map(String);
  const only = constraints[0];
  return Array.isArray(only) ? only.map(String).join(', ') : String(only);
}
