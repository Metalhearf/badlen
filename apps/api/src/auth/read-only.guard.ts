import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { msg } from '../common/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The non-safe requests the demonstration account is allowed to make.
 *
 * Signing out, and taking the export. One of the two is a mutation and the other is
 * not, which is why this is a list of routes and not a rule about verbs: what has to be
 * refused is a write, and `POST` is only a guess at one. The name, the password, the
 * sessions, the second factor and the preferences of the shared account stay as the
 * seed left them.
 *
 * `POST /data/export` writes nothing. It reads the reader's own rows and answers with
 * them, and its safe twin `GET /data/export?scope=full` has always passed through here,
 * so nothing about the shared account becomes readable that was not readable already:
 * the body exists so that a passphrase travels outside the URL, the access log and the
 * browser history. The one write on that route is
 * `AchievementsService.record(userId, 'data_exported')`, which reads `isDemo` itself and
 * returns without writing, so the demonstration comes back through it having left no
 * row. What the body does add over the query string is the seal, and a sealed payload
 * is the one that carries the stored provider secrets: this account holds none and can
 * hold none, because every route that writes a `Credential` is refused right here.
 *
 * That button was a `GET` until 1 August 2026, when the passphrase moved into a body
 * (7d4bf81c). The demonstration lost its export in the same commit, unnoticed, and with
 * it the tier-4 milestone that names it: the visitor read "La démonstration est en
 * lecture seule" on a screen offering them a file, and `data_exported` stayed grey
 * whatever they did.
 *
 * An allow list rather than the exemption it replaced, which passed every path holding
 * `/auth/`. That was written to let a visitor sign out and it also opened `PATCH
 * /auth/me` (rename the shared account for everyone after you), `POST
 * /auth/sessions/revoke-others` (throw the other visitors out), the `/auth/2fa/*`
 * routes, and `POST /auth/password`, which asks for the current password and is handed
 * it by the sign-in screen: `demo` / `demo` is printed there, so a visitor could lock
 * the demonstration for good. The direction of the default is the fix. A route added
 * under `/auth/` tomorrow is refused to the demonstration until someone writes it on
 * this list, instead of being opened by the shape of its path.
 *
 * The keys are `METHOD /path`, with the global `api` prefix stripped and the path
 * lower-cased, because Express routes case-insensitively and the comparison has to
 * agree with what actually reached the handler.
 */
const DEMO_ALLOWED = new Set(['POST /auth/logout', 'POST /data/export']);

const API_PREFIX = /^\/api(?=\/|$)/;

function routeOf(req: Request): string {
  const path = req.path.toLowerCase().replace(API_PREFIX, '').replace(/\/+$/, '');
  return `${req.method.toUpperCase()} ${path}`;
}

/**
 * Blocks every mutation performed by a read-only demo account. Runs after
 * JwtAuthGuard, so req.user is set on protected routes. Read methods pass
 * through, as do the sign-in routes, which are public and carry no user at all.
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
