import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../prisma/prisma.service';
import { msg } from '../common/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The non-safe requests the demonstration account is allowed to make: signing out, and
 * taking the export. A list of routes, not a rule about verbs or paths: a pass on all of
 * `/auth/` would let a visitor rename the shared account or change its printed password.
 *
 * `POST /data/export` writes nothing (it is `GET /data/export` with the passphrase out of
 * the URL); its milestone write checks `isDemo` itself, and this account holds no
 * credential to seal.
 *
 * Keys are `METHOD /path`, prefix stripped, lower-cased: Express routes case-insensitively.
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
 * Safe methods pass on the verb alone, so a handler writing during a GET checks `isDemo`
 * itself (`AchievementsService.record`, `PositionsService.compositionForAsset`).
 *
 * Declared twice, both needed: globally in `app.module.ts`, after JwtAuthGuard, and again
 * on `PublicApiController`, because the /v1 routes are `@Public()` and ApiKeyGuard sets
 * `req.user` only after every global guard has run.
 */
@Injectable()
export class ReadOnlyGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (this.config.get('DEMO_LOCAL_COPY', { infer: true })) return true;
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
