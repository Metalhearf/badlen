import type { ValidationArguments, ValidationOptions } from 'class-validator';
import { msg, msgWith, type MessageKey, type ParameterizedKey } from './errors';

/**
 * A schema refusal in the reader's language.
 *
 * class-validator renders its own message in English, and a schema refusal is the
 * first thing a form shows: it lands verbatim in the red banner above the fields.
 * So every validating decorator in this application carries one of the two options
 * below, and the sentence itself lives in `errors.ts` beside every other sentence
 * the API says, in both languages.
 *
 * Both take a function rather than a string, because class-validator calls it while
 * the request is being served and `msg()` then reads the locale the middleware
 * resolved. A plain string would be frozen at import time, in whatever language the
 * file happened to be written in.
 *
 * This started on the authentication DTOs, which were translated first and alone;
 * it moved here unchanged when the other 200-odd refusals followed, so there is one
 * mechanism and not two.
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
 * A sentence that quotes the threshold, taken from the decorator that refused.
 *
 * This is the whole defence against the one failure this surface invites: a
 * `@MaxLength(80)` whose column grows to 120 while its sentence still says eighty.
 * A message confidently quoting a bound nobody enforces is worse than an English
 * one, because a reader who obeys it is still refused. `constraints` is what the
 * decorator was handed, so the two cannot come apart: the sentence quotes 120 the
 * moment the decorator does, without anybody remembering to look.
 *
 * `@IsIn` lands here too, its constraint being the accepted set rather than a
 * bound: naming what is accepted is the only useful thing that refusal can say.
 */
export function saysLimit(key: ParameterizedKey, extra?: Extra): ValidationOptions {
  return {
    message: (args: ValidationArguments) => msgWith(key, readConstraint(args.constraints)),
    ...extra,
  };
}

/**
 * A sentence quoting a figure the decorator cannot hand over.
 *
 * `@Matches` is the one decorator whose constraint is a pattern rather than a bound, so
 * a sentence saying how many digits a code carries has nowhere to read it from. The
 * caller passes it instead, and the rule that keeps `saysLimit`'s guarantee is that
 * what it passes is the named constant the pattern was built from, never a literal.
 * Nothing here can check that, so `dto-message.test.ts` does: a figure typed inside one
 * of these calls fails the suite.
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
