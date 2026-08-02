import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { ApiKeyScope } from '@badlen/shared';
import { ApiKeysService } from './api-keys.service';
import { SCOPES_KEY } from './scopes.decorator';
import { msg, msgWith } from '../common/errors';

/**
 * Authenticates the programmatic /v1 surface with a bearer API key (NOT a JWT
 * cookie). Routes it protects must also be marked @Public() so the global
 * JwtAuthGuard bypasses them; this guard is the sole authenticator there.
 * A @Scopes(...) declaration on the handler is then checked against the key.
 *
 * NOTE: rate limiting. This used to say a throttler was not wired yet, and one has
 * been since: `AppThrottlerGuard` is the first of the three global APP_GUARDs in
 * `app.module.ts`, Nest runs a global guard before a controller-scoped one like this,
 * and no /v1 route opts out. So a bearer guess is already counted before `verify()`
 * below is reached, and reading this note as "the /v1 surface is unmetered" is the one
 * conclusion it must not produce.
 *
 * What covers these routes is the generous global tier and only that: 300 per minute
 * per route per caller address, since @nestjs/throttler keys its counters on the
 * handler plus the address. The two things this note has always asked for are still
 * absent. The counter is per address and not per key, so two addresses get two budgets
 * against the same key; and no /v1 handler carries `@ThrottleCredentials()`, the strict
 * tier the routes that check a password use. `throttling.test.ts` holds both halves.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly apiKeys: ApiKeysService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = this.extractBearer(req);
    if (!token) throw new UnauthorizedException(msg('apiKey.missing'));

    const key = await this.apiKeys.verify(token);
    if (!key) throw new UnauthorizedException(msg('apiKey.invalidOrRevoked'));

    const required = this.reflector.getAllAndOverride<ApiKeyScope[]>(SCOPES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required && required.length > 0) {
      const missing = required.filter((s) => !key.scopes.includes(s));
      if (missing.length > 0) {
        throw new ForbiddenException(msgWith('apiKey.missingScope', missing.join(', ')));
      }
    }

    // Attach the resolved user so CurrentUser (and services scoped by userId) work.
    (req as Request & { user: { id: string }; apiKey: typeof key }).user = { id: key.userId };
    (req as Request & { apiKey: typeof key }).apiKey = key;
    return true;
  }

  private extractBearer(req: Request): string | undefined {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
    return undefined;
  }
}
