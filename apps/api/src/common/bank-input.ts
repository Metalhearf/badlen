import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isValidBic, isValidIban } from '@badlen/shared';
import { msg, type MessageKey } from './errors';

/**
 * A bank identifier held to the shared check the form also runs (an IBAN's mod-97 is not a
 * shape). The empty string passes: it is how an optional text field is cleared.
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
        validate: (value: unknown) => typeof value === 'string' && (value === '' || isValid(value)),
      },
    });
}

/** An IBAN, or the empty string that clears one. */
export function IbanString(options?: ValidationOptions): PropertyDecorator {
  return bankIdentifier(isValidIban, 'account.ibanInvalid', options);
}

/** A BIC, or the empty string that clears one. */
export function BicString(options?: ValidationOptions): PropertyDecorator {
  return bankIdentifier(isValidBic, 'account.bicInvalid', options);
}
