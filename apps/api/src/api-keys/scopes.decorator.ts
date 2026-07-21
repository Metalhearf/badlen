import { SetMetadata } from '@nestjs/common';
import type { ApiKeyScope } from '@badlen/shared';

export const SCOPES_KEY = 'apiKeyScopes';

/** Declares the scope(s) an API-key-guarded route requires. */
export const Scopes = (...scopes: ApiKeyScope[]) => SetMetadata(SCOPES_KEY, scopes);
