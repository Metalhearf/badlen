import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { msg } from '../common/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Blocks every mutation performed by a read-only demo account. Runs after
 * JwtAuthGuard, so req.user is set on protected routes. Read methods pass
 * through, and the auth routes (login, logout, refresh, demo) are always
 * allowed so a demo visitor can still sign out.
 */
@Injectable()
export class ReadOnlyGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (req.path.includes('/auth/')) return true;
    const userId = req.user?.id;
    if (!userId) return true; // public/unauthenticated route: nothing to protect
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
