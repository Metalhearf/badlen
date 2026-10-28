import { registerDecorator, type ValidationOptions } from 'class-validator';

/**
 * Each item once, by what `key` reads off it, in one pass over a Set.
 *
 * class-validator's own `@ArrayUnique` compares every pair, and the size cap beside it does
 * not stop the scan: 100 000 choices held the one event loop 27 s for every reader.
 */
export function ArrayUniqueBy<T>(
  key: (item: T) => unknown,
  options?: ValidationOptions,
): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'arrayUniqueBy',
      target: target.constructor,
      propertyName: property as string,
      options,
      validator: {
        validate: (value: unknown) =>
          Array.isArray(value) && new Set((value as T[]).map(key)).size === value.length,
      },
    });
}
