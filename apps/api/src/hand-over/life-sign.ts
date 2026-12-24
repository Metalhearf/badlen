import { and, not } from '@prisma/orm-postgres/orm-client';
import type { Db, Queryable, Tx } from '../prisma/db';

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
  db: Queryable,
  userId: string,
  channel: Channel,
): Promise<void> {
  const now = new Date();
  const count = await db.orm.public.Relay.where({ userId })
    .where((r) => r.stage.lt(SENT))
    .updateAndCount({ stage: 0, stageAt: now, lastAliveAt: now, aliveTokenHash: null });
  if (count) await journal(db, userId, 'alive', channel);
  // Seen by a send of the letter still under way, which starts over if it fails.
  else await db.orm.public.Relay.where({ userId }).updateAll({ lastAliveAt: now });
}

/**
 * After a password change or a sign-out of the others: a relay not yet sent waits for its
 * owner, who may not be the one who last set it. Answers the relay held, to name its address.
 */
export async function holdRelay(
  db: Queryable,
  userId: string,
): Promise<{ relativeName: string; relativeEmail: string } | null> {
  const relay = await db.orm.public.Relay.where({ userId }).first();
  if (!relay) return null;
  const count = await db.orm.public.Relay.where({ id: relay.id })
    .where((r) => r.stage.lt(SENT))
    .updateAndCount({ heldAt: new Date() });
  if (!count) return null;
  await journal(db, userId, 'held', relay.relativeEmail);
  return relay;
}

/** A cap's count and the event it lets through, one reader at a time. */
export function underRelayLock<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const key = `badlen:relay:${userId}`;
    await tx.execute(
      tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`.affectedCount().build(),
    );
    return fn(tx);
  });
}

export async function journal(db: Queryable, userId: string, kind: string, detail?: string) {
  // Stamped here rather than by the database, so the day it counts in is the app's own clock.
  const at = new Date();
  await db.orm.public.RelayEvent.create({ userId, kind, detail: detail ?? null, at });
  const dayAgo = new Date(at.getTime() - DAY);
  const old = await db.orm.public.RelayEvent.where({ userId })
    .where((e) => not(and(e.kind.in(COUNTED), e.at.gt(dayAgo))))
    .orderBy((e) => e.at.desc())
    .offset(KEPT_EVENTS)
    .select('id')
    .all();
  if (old.length)
    await db.orm.public.RelayEvent.where((e) => e.id.in(old.map((o) => o.id))).deleteAll();
}
