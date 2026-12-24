/**
 * Whether a failure means the database was not there, rather than the query being wrong.
 *
 * Prisma throws a `SqlConnectionError` when no connection opens or one drops: a refused
 * socket, an unknown host, a server that hung up. A refused password comes back as a
 * `SqlQueryError` with its SQLSTATE, but no query can fix it either. None of these say
 * anything about the query, so the caller can only wait for the database and try later.
 * Matched on the documented `kind` and `sqlState` fields: the classes are not exported.
 */
const AUTHENTICATION_FAILED = new Set(['28000', '28P01']);

export function isDatabaseUnreachable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const { kind, sqlState } = err as { kind?: unknown; sqlState?: unknown };
  if (kind === 'sql_connection') return true;
  return (
    kind === 'sql_query' && typeof sqlState === 'string' && AUTHENTICATION_FAILED.has(sqlState)
  );
}
