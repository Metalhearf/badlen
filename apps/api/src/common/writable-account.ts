import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Queryable } from '../prisma/db';
import { msg } from './errors';

/** An archived account takes nothing until it is reactivated, which `patch` still does. */
export function refuseArchived(account: { archivedAt: Date | null }) {
  if (account.archivedAt) throw new ConflictException(msg('account.archived'));
}

/** The reader's own account, open to a write. */
export async function writableAccount(db: Queryable, userId: string, id: string) {
  const account = await db.orm.public.Account.where({ id, userId }).first();
  if (!account) throw new NotFoundException(msg('account.notFound'));
  refuseArchived(account);
  return account;
}
