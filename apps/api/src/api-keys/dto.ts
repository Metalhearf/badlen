import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { API_KEY_SCOPES, type ApiKeyScope } from '@badlen/shared';
import { says, saysLimit } from '../common/dto-message';

export class CreateApiKeyDto {
  @IsString(says('apiKey.nameNotText'))
  @MinLength(1, saysLimit('apiKey.nameTooShort'))
  @MaxLength(80, saysLimit('apiKey.nameTooLong'))
  name!: string;

  // Non-empty subset of API_KEY_SCOPES, reads and writes alike. Anything outside the
  // set is rejected.
  @IsArray(says('apiKey.scopesNotArray'))
  @ArrayNotEmpty(says('apiKey.scopeRequired'))
  @ArrayUnique(says('apiKey.scopesRepeated'))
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

  @IsArray(says('import.transactionsNotArray'))
  transactions!: unknown[];
}
