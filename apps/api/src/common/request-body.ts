import { json, type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { SESSION_401, sessionIsLive } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { msg } from './errors';
import { localeContext } from './request-locale';

const KEY_ROUTE = '/api/v1/import';

/** The routes whose body is a whole file or a batch, and what each really needs. */
const LARGE_BODY_ROUTES: Record<string, string> = {
  '/api/data/import': '25mb',
  '/api/import/statement': '25mb',
  [KEY_ROUTE]: '25mb',
  // 50 000 choices of about 130 bytes.
  '/api/transactions/auto-categorize/apply': '8mb',
  // Every cap of course.service.ts filled.
  '/api/course/progress': '2mb',
};

/**
 * JSON only: a form a page on another site can post never reaches a controller. Neither
 * parser inflates: no client of ours compresses a body, and 25 KB of gzip inflated to
 * 25 MB before any guard. Mounted after the security headers (security-headers.test.ts).
 *
 * A large body is read only for a caller whose live session or key verifies, since the guards run
 * once the body is parsed; anyone else meets the guard's own 401 here, so an expired session
 * is renewed rather than told its file is too large.
 */
export function mountBodyParsers(app: NestExpressApplication): void {
  const jwt = app.get(JwtService, { strict: false });
  const apiKeys = app.get(ApiKeysService, { strict: false });
  const prisma = app.get(PrismaService, { strict: false });
  const refusal = async (req: Request, route: string): Promise<Error | null> => {
    const auth = req.headers.authorization;
    const bearer = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : undefined;
    if (route === KEY_ROUTE) {
      if (!bearer) return new UnauthorizedException(msg('apiKey.missing'));
      const key = await apiKeys.verify(bearer).catch(() => null);
      return key ? null : new UnauthorizedException(msg('apiKey.invalidOrRevoked'));
    }
    const token = (req.cookies as Record<string, string>).access_token || bearer;
    const claims = token
      ? await jwt.verifyAsync<{ sub: string; sid?: string }>(token).catch(() => null)
      : null;
    const live = claims && (await sessionIsLive(prisma, claims.sub, claims.sid).catch(() => false));
    if (live) return null;
    const message = msg(token ? 'auth.invalidAccessToken' : 'auth.missingAccessToken');
    return new UnauthorizedException({ message, code: SESSION_401 });
  };
  for (const [route, limit] of Object.entries(LARGE_BODY_ROUTES)) {
    const parse = json({ limit, inflate: false });
    app.use(
      route,
      cookieParser(),
      localeContext(),
      (req: Request, res: Response, next: NextFunction) => {
        void refusal(req, route).then((refused) =>
          refused ? next(refused) : parse(req, res, next),
        );
      },
    );
  }
  app.useBodyParser('json', { limit: '100kb', inflate: false });
}
