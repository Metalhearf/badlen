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
 * Blocks every mutation performed by a read-only demo account.
 *
 * Declared twice, and both declarations are load-bearing.
 *
 * As the third global guard in `app.module.ts` it covers the session surface: it runs
 * after JwtAuthGuard, so `req.user` is set on a protected route and the account behind
 * it can be read. Read methods pass through, and so do the sign-in routes, which are
 * public and carry no user at all -- which is what the `!userId` branch below is for.
 *
 * That branch is also why the guard has to be named a second time, on
 * `PublicApiController`. The /v1 routes are `@Public()`, so nothing has set `req.user`
 * by the time a global guard runs; the guard concluded "public route" and returned true,
 * and ApiKeyGuard set `req.user` from the bearer key *afterwards*, because Nest runs
 * every global guard before any controller-scoped one. The five /v1 writes were
 * therefore outside this guard altogether: measured on an `isDemo` account holding a
 * key, `POST /api/accounts` answered 403 and `POST /api/v1/accounts` answered 201.
 * Declared after ApiKeyGuard on that controller, this same class runs a second time
 * with the key's owner in `req.user` and refuses what the session surface refuses.
 *
 * Not exploitable on a standard install when it was found -- `isDemo` is set only by
 * `demo-seed.service.ts`, and that account cannot mint a key because `POST /api-keys` is
 * refused right here. The defect was that the sentence above said otherwise, and the
 * test that read it built its own ExecutionContext with `user` already set, so it could
 * not see the order it claimed to check. It boots a real application now.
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
