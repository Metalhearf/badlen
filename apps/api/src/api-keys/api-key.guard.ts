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
 * NOTE: rate limiting belongs here (per key / per IP) before verify(), to blunt
 * brute force of the bearer token. Not added in Phase 1 (no throttler wired yet).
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
