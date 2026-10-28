import { ForbiddenException } from '@nestjs/common';
import { msg, type MessageKey } from '../common/errors';
import type { Prisma } from '../generated/prisma/client';

/**
 * Refuses when `targetId` is the last real administrator. Counted with `isDemo: false` like
 * the promotion at boot: the read-only demo account administers nothing. The rows are
 * locked so two administrators demoting each other at once cannot both see the other left.
 */
export async function refuseLastAdmin(
  tx: Prisma.TransactionClient,
  targetId: string,
  refusal: MessageKey,
): Promise<void> {
  const admins = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User" WHERE role = 'admin' AND "isDemo" = false FOR UPDATE`;
  if (admins.length <= 1 && admins.some((a) => a.id === targetId)) {
    throw new ForbiddenException(msg(refusal));
  }
}
