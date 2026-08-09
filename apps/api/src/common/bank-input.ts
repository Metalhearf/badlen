import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isValidBic, isValidIban } from '@badlen/shared';
import { msg, type MessageKey } from './errors';

/**
 * The two bank identifiers a write route accepts, held to the shared checks.
 *
 * `@Matches` covers neither: a BIC's shape is a regex, but the message and the empty
 * case would then be spelled once per route, and an IBAN is not a shape at all -- it
 * carries a mod-97 checksum, which is the whole reason a mistyped digit is caught here
 * rather than by a bank three days later. Both read `packages/shared`, so what the API
 * stores and what the form lets a reader type are one rule.
 *
 * The empty string passes both, because it is how every optional text field on the
 * accounts route is cleared. Absent leaves the column alone; empty empties it.
 */
function bankIdentifier(
  isValid: (value: string) => boolean,
  key: MessageKey,
  options?: ValidationOptions,
): PropertyDecorator {
  return (target, property) =>
    registerDecorator({
      name: 'bankIdentifier',
      target: target.constructor,
      propertyName: property as string,
      options: { message: msg(key), ...options },
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && (value === '' || isValid(value)),
      },
    });
}

/** An IBAN, or the empty string that clears one. Shape and checksum both. */
export function IbanString(options?: ValidationOptions): PropertyDecorator {
  return bankIdentifier(isValidIban, 'account.ibanInvalid', options);
}

/** A BIC, or the empty string that clears one. Shape only: a BIC has no checksum. */
export function BicString(options?: ValidationOptions): PropertyDecorator {
  return bankIdentifier(isValidBic, 'account.bicInvalid', options);
}
