import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { API_KEY_SCOPES, type ApiKeyScope, type CanonicalTransactionInput } from '@badlen/shared';
import { ArrayUniqueBy } from '../common/array-input';
import { says, saysLimit } from '../common/dto-message';
import { IsPasswordProof, SecondFactorDto } from '../auth/dto';

/** A key outlives the session that minted it, so minting one takes the password and second factor. */
export class CreateApiKeyDto extends SecondFactorDto {
  @IsPasswordProof()
  password!: string;

  @IsString(says('apiKey.nameNotText'))
  @MinLength(1, saysLimit('apiKey.nameTooShort'))
  @MaxLength(80, saysLimit('apiKey.nameTooLong'))
  name!: string;

  // Non-empty subset of API_KEY_SCOPES, reads and writes alike. Anything outside the
  // set is rejected.
  @IsArray(says('apiKey.scopesNotArray'))
  @ArrayNotEmpty(says('apiKey.scopeRequired'))
  @ArrayUniqueBy((scope: unknown) => scope, says('apiKey.scopesRepeated'))
  @IsIn(API_KEY_SCOPES as readonly string[], saysLimit('apiKey.scopesUnknown', { each: true }))
  scopes!: ApiKeyScope[];

  // Optional ISO date; the key becomes invalid past this instant.
  @IsOptional()
  @IsISO8601({}, says('apiKey.invalidExpiry'))
  expiresAt?: string;
}

/** Body for POST /v1/import: canonical transactions validated deeply in the service. */
export class V1ImportDto {
  @IsString(says('import.accountIdNotText'))
  accountId!: string;

  /**
   * Declared with the schema's own input type rather than `unknown[]`, which is what it
   * carried while nothing read the declaration. `@IsArray` is the whole of what
   * class-validator checks here on purpose, the lines themselves are parsed by
   * `canonicalTransactionSchema` in the import service, which answers 400 on a bad one,
   * and the type says which schema that is. The generated REST API reference prints the
   * field from it, so a column added to the canonical line reaches the reference in the
   * same edit instead of leaving it saying `unknown`.
   */
  @IsArray(says('import.transactionsNotArray'))
  // A statement goes in one call, and none comes near it; the pairing reads every stored leg.
  @ArrayMaxSize(20_000, saysLimit('import.transactionsTooMany'))
  transactions!: CanonicalTransactionInput[];
}
