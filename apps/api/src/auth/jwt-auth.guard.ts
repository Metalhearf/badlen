import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './decorators';
import { msg } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Marks a 401 as about the session, not what was typed: the browser renews and retries
 * only these, so a wrong password is never replayed against the rate limiter. Read by
 * apps/web/src/lib/api.ts.
 */
export const SESSION_401 = 'session';

/**
 * Whether the session a token was minted beside still stands. Every way a session
 * ends only writes `revokedAt` on its refresh row, so without this an ended session
 * kept working until the access token expired. No `sid`, or a purged row: over.
 */
export async function sessionIsLive(
  prisma: PrismaService,
  userId: string,
  sessionId?: string,
): Promise<boolean> {
  if (!sessionId) return false;
  const session = await prisma.refreshToken.findUnique({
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
      if (!(await sessionIsLive(this.prisma, sub, sid))) throw new Error('session ended');
      (req as Request & { user: { id: string } }).user = { id: sub };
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
