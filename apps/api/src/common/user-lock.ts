import type { Tx } from '../prisma/db';

/** One reader's `scope`, one writer at a time, until the transaction ends. */
export async function lockUserScope(tx: Tx, scope: string, userId: string): Promise<void> {
  const key = `badlen:${scope}:${userId}`;
  await tx.execute(
    tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`.affectedCount().build(),
  );
}
