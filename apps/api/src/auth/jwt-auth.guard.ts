import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './decorators';
import { msg } from '../common/errors';

/**
 * The mark that says a 401 is about the session and not about what was typed.
 *
 * Both are 401s and the browser has to tell them apart: a dead access token is
 * renewed silently and the request sent again, while a wrong password is an answer
 * to show. Without this, the web client renewed on every 401 and replayed the wrong
 * password behind the reader's back, which is one more attempt against the rate
 * limiter for nothing. Read by apps/web/src/lib/api.ts; changing the string means
 * changing it there too.
 */
export const SESSION_401 = 'session';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(req);
    if (!token)
      throw new UnauthorizedException({
        message: msg('auth.missingAccessToken'),
        code: SESSION_401,
      });

    try {
      const payload = await this.jwt.verifyAsync<{ sub: string }>(token);
      (req as Request & { user: { id: string } }).user = { id: payload.sub };
      return true;
    } catch {
      throw new UnauthorizedException({
        message: msg('auth.invalidAccessToken'),
        code: SESSION_401,
      });
    }
  }

  private extractToken(req: Request): string | undefined {
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.access_token;
    if (cookieToken) return cookieToken;
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    return undefined;
  }
}
