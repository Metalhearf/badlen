import type { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/** The stage at which the letter has left; nothing the reader does after it calls it back. */
export const SENT = 5;
const KEPT_EVENTS = 100;
const DAY = 86_400_000;
/** What a daily cap counts: the trim leaves them until their day is over. */
const COUNTED = ['armed', 'trial_sent', 'code_failed'];

type Channel = 'login' | 'button' | 'link';

/**
 * A sign of life puts the relay back to its start, unless the letter has already left: a
 * reader who comes back after that stops the relay, which closes the online copy.
 */
export async function recordLifeSign(
  prisma: PrismaService,
  userId: string,
  channel: Channel,
): Promise<void> {
  const now = new Date();
  const { count } = await prisma.relay.updateMany({
    where: { userId, stage: { lt: SENT } },
    data: { stage: 0, stageAt: now, lastAliveAt: now, aliveTokenHash: null },
  });
  if (count) await journal(prisma, userId, 'alive', channel);
  // Seen by a send of the letter still under way, which starts over if it fails.
  else await prisma.relay.updateMany({ where: { userId }, data: { lastAliveAt: now } });
}

/**
 * After a password change or a sign-out of the others: a relay not yet sent waits for its
 * owner, who may not be the one who last set it. Answers the relay held, to name its address.
 */
export async function holdRelay(
  prisma: PrismaService,
  userId: string,
): Promise<{ relativeName: string; relativeEmail: string } | null> {
  const relay = await prisma.relay.findUnique({ where: { userId } });
  if (!relay) return null;
  const { count } = await prisma.relay.updateMany({
    where: { id: relay.id, stage: { lt: SENT } },
    data: { heldAt: new Date() },
  });
  if (!count) return null;
  await journal(prisma, userId, 'held', relay.relativeEmail);
  return relay;
}

/** A cap's count and the event it lets through, one reader at a time. */
export function underRelayLock<T>(
  prisma: PrismaService,
  userId: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`badlen:relay:${userId}`}))`;
    return fn(tx);
  });
}

export async function journal(
  prisma: Prisma.TransactionClient,
  userId: string,
  kind: string,
  detail?: string,
) {
  // Stamped here rather than by the database, so the day it counts in is the app's own clock.
  const at = new Date();
  await prisma.relayEvent.create({ data: { userId, kind, detail, at } });
  const old = await prisma.relayEvent.findMany({
    where: { userId, NOT: { kind: { in: COUNTED }, at: { gt: new Date(at.getTime() - DAY) } } },
    orderBy: { at: 'desc' },
    skip: KEPT_EVENTS,
    select: { id: true },
  });
  if (old.length)
    await prisma.relayEvent.deleteMany({ where: { id: { in: old.map((e) => e.id) } } });
}
