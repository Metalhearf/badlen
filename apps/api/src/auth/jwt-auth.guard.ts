import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './decorators';
import { msg } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';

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
    private readonly prisma: PrismaService,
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
      const { sub, sid } = await this.jwt.verifyAsync<{ sub: string; sid?: string }>(token);
      if (!(await this.sessionIsLive(sub, sid))) throw new Error('session ended');
      (req as Request & { user: { id: string } }).user = { id: sub };
      return true;
    } catch {
      throw new UnauthorizedException({
        message: msg('auth.invalidAccessToken'),
        code: SESSION_401,
      });
    }
  }

  /**
   * Whether the session this token was minted beside is still standing.
   *
   * Signing out, "sign out the others", revoking one device, a password change and a
   * password reset all write `revokedAt` on a `RefreshToken` row and nothing else, so
   * without this an ended session kept reading and writing until the access token
   * expired on its own, fifteen minutes the security page had already said were over.
   * The token names its row, and one lookup on a primary key is what makes all five
   * endings reach it.
   *
   * A token signed before the claim existed names no session, and a row the cleanup
   * service has already deleted is a session that ended at least two days ago: both are
   * over. The refusal carries the guard's session marker, so the browser renews against
   * the refresh cookie and the reader never sees the deploy.
   */
  private async sessionIsLive(userId: string, sessionId?: string): Promise<boolean> {
    if (!sessionId) return false;
    const session = await this.prisma.refreshToken.findUnique({
      where: { id: sessionId },
      select: { userId: true, revokedAt: true, expiresAt: true },
    });
    return (
      session !== null &&
      session.userId === userId &&
      session.revokedAt === null &&
      session.expiresAt > new Date()
    );
  }

  private extractToken(req: Request): string | undefined {
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.access_token;
    if (cookieToken) return cookieToken;
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    return undefined;
  }
}
