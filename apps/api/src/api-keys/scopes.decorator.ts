import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { ApiKeyScope } from '@badlen/shared';

export const SCOPES_KEY = 'apiKeyScopes';

/** Declares the scope(s) an API-key-guarded route requires. */
export const Scopes = (...scopes: ApiKeyScope[]) => SetMetadata(SCOPES_KEY, scopes);

/**
 * The scopes the key really carries, as ApiKeyGuard resolved them.
 *
 * `@Scopes` gates the URL; this is what lets a handler size its answer. A reader ticking
 * one scope in the settings screen is withholding the figures the others name, and a
 * route that composes its answer from the whole valuation hands them over anyway unless
 * it asks. Empty when no key was resolved, so a field another scope reserves is withheld
 * rather than served by default.
 */
export const KeyScopes = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<{ apiKey?: { scopes: ApiKeyScope[] } }>();
  return req.apiKey?.scopes ?? [];
});
