import { ForbiddenException } from '@nestjs/common';
import { msg, type MessageKey } from '../common/errors';
import type { Tx } from '../prisma/db';

/**
 * Refuses when `targetId` is the last real administrator. Counted with `isDemo: false` like
 * the promotion at boot: the demo account administers nothing. The rows are
 * locked so two administrators demoting each other at once cannot both see the other left.
 */
export async function refuseLastAdmin(
  tx: Tx,
  targetId: string,
  refusal: MessageKey,
): Promise<void> {
  const admins = await tx.orm.public.User.where({ role: 'admin', isDemo: false })
    .select('id')
    .forUpdate()
    .all();
  if (admins.length <= 1 && admins.some((a) => a.id === targetId)) {
    throw new ForbiddenException(msg(refusal));
  }
}
