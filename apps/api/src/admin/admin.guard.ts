import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { DB, type Db } from '../prisma/db';
import { msg } from '../common/errors';

/** Allows only users with the `admin` role. Runs after the global JwtAuthGuard,
 * so req.user is already set on protected routes. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(DB) private readonly db: Db) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    const userId = req.user?.id;
    if (!userId) throw new ForbiddenException(msg('admin.only'));
    const user = await this.db.orm.public.User.where({ id: userId }).select('role').first();
    if (user?.role !== 'admin') throw new ForbiddenException(msg('admin.only'));
    return true;
  }
}
