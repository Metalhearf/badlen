import type { Db, Queryable, Tx } from '../prisma/db';

/**
 * One reader's credentials, one writer at a time. The remedies (password change, reset,
 * sign-out of the others) and everything that issues a session, key or relay under a
 * proof take it, so an issuance lands either before a remedy's sweep, which then reaches
 * it, or after, where it finds the password it was proved with gone and refuses.
 *
 * Ordering: a caller that also takes `underRelayLock` takes that one first. The remedies
 * never take the relay lock while holding this one.
 */
export async function lockCredentials(tx: Tx, userId: string): Promise<void> {
  const key = `badlen:credentials:${userId}`;
  await tx.execute(
    tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`.affectedCount().build(),
  );
}

export function underCredentialLock<T>(
  db: Db,
  userId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await lockCredentials(tx, userId);
    return fn(tx);
  });
}

/** Whether `passwordHash` is still the reader's: a change or reset since it was proved replaces it. */
export async function passwordStillHeld(
  q: Queryable,
  userId: string,
  passwordHash: string,
): Promise<boolean> {
  const user = await q.orm.public.User.where({ id: userId }).select('passwordHash').first();
  return user?.passwordHash === passwordHash;
}
