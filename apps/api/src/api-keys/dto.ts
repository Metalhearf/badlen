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

export class CreateApiKeyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  // Non-empty subset of API_KEY_SCOPES, reads and writes alike. Anything outside the
  // set is rejected.
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsIn(API_KEY_SCOPES as readonly string[], { each: true })
  scopes!: ApiKeyScope[];

  // Optional ISO date; the key becomes invalid past this instant.
  @IsOptional()
  @IsISO8601()
  expiresAt?: string;
}

/** Body for POST /v1/import: canonical transactions validated deeply in the service. */
export class V1ImportDto {
  @IsString()
  accountId!: string;

  @IsArray()
  transactions!: unknown[];
}
