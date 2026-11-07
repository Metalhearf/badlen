import type { ValidationArguments, ValidationOptions } from 'class-validator';
import { msg, msgWith, type MessageKey, type ParameterizedKey } from './errors';

// Messages are functions so class-validator renders them during the request, in its locale.

/** `each` applies the check per array item. */
interface Extra {
  each?: boolean;
}

/** A sentence nothing in the decorator parameterizes. */
export function says(key: MessageKey, extra?: Extra): ValidationOptions {
  return { message: () => msg(key), ...extra };
}

/** A sentence quoting the refusing decorator's own bound or accepted set. */
export function saysLimit(key: ParameterizedKey, extra?: Extra): ValidationOptions {
  return {
    message: (args: ValidationArguments) => msgWith(key, readConstraint(args.constraints)),
    ...extra,
  };
}

/**
 * A figure the decorator cannot hand over (a pattern carries no bound): pass the constant the
 * pattern was built from, never a literal (`dto-message.test.ts`).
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
