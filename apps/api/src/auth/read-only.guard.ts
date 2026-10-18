import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { msg } from '../common/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The non-safe requests the demonstration account is allowed to make: signing out, and
 * taking the export. A list of routes rather than a rule about verbs, because what has
 * to be refused is a write and `POST` is only a guess at one.
 *
 * `POST /data/export` writes nothing: it reads the reader's own rows, and its safe twin
 * `GET /data/export` has always passed, so the body only keeps a passphrase out of the
 * URL, the access log and the browser history. Its one write, recording the
 * `data_exported` milestone, reads `isDemo` itself and returns. The seal it adds carries
 * the stored provider secrets, and this account can hold none, because every route that
 * writes a `Credential` is refused right here.
 *
 * An allow list rather than a pattern over the path. A rule passing everything under
 * `/auth/` lets a visitor sign out and also rename the shared account, throw the other
 * visitors out, enrol a second factor, or change a password whose current value is
 * printed on the sign-in screen. Here a route added under `/auth/` is refused until
 * somebody writes it on this list.
 *
 * The keys are `METHOD /path`, with the global prefix stripped and the path lower-cased,
 * because Express routes case-insensitively.
 */
const DEMO_ALLOWED = new Set(['POST /auth/logout', 'POST /data/export']);

const API_PREFIX = /^\/api(?=\/|$)/;

function routeOf(req: Request): string {
  const path = req.path.toLowerCase().replace(API_PREFIX, '').replace(/\/+$/, '');
  return `${req.method.toUpperCase()} ${path}`;
}

/**
 * Blocks the mutations a read-only demo account performs with a verb that declares one.
 *
 * A safe method is let through on its verb alone, above `req.user` and above the `isDemo`
 * column, and a verb is a declaration rather than a reading: one GET path refreshes a
 * week-long cache on an Asset row, and nothing here saw it. So a handler that writes
 * while serving a safe method asks `isDemo` for itself, as `AchievementsService.record`
 * and `PositionsService.compositionForAsset` do, and this guard is not what holds it.
 *
 * Declared twice, and both declarations are load-bearing. As a global guard in
 * `app.module.ts` it covers the session surface, running after JwtAuthGuard so `req.user`
 * is set; the sign-in routes are public and carry no user, which is the `!userId` branch.
 *
 * That branch is why it is named again on `PublicApiController`. The /v1 routes are
 * `@Public()`, and Nest runs every global guard before any controller-scoped one, so
 * ApiKeyGuard sets `req.user` from the bearer key only afterwards and a global pass would
 * leave the /v1 writes outside this guard. Declared after ApiKeyGuard, the same class
 * runs a second time with the key's owner in `req.user`.
 */
@Injectable()
export class ReadOnlyGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    if (SAFE_METHODS.has(req.method)) return true;
    const userId = req.user?.id;
    if (!userId) return true; // public/unauthenticated route: nothing to protect
    if (DEMO_ALLOWED.has(routeOf(req))) return true;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isDemo: true },
    });
    if (user?.isDemo) {
      throw new ForbiddenException(msg('auth.demoReadOnly'));
    }
    return true;
  }
}
