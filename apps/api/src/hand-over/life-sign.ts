import type { PrismaService } from '../prisma/prisma.service';

/** The stage at which the letter has left; nothing the reader does after it calls it back. */
export const SENT = 5;
const KEPT_EVENTS = 100;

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

export async function journal(
  prisma: PrismaService,
  userId: string,
  kind: string,
  detail?: string,
) {
  // Stamped here rather than by the database, so the day it counts in is the app's own clock.
  await prisma.relayEvent.create({ data: { userId, kind, detail, at: new Date() } });
  const old = await prisma.relayEvent.findMany({
    where: { userId },
    orderBy: { at: 'desc' },
    skip: KEPT_EVENTS,
    select: { id: true },
  });
  if (old.length)
    await prisma.relayEvent.deleteMany({ where: { id: { in: old.map((e) => e.id) } } });
}
