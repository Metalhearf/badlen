/**
 * Whether a failure means the database was not there, rather than the query being wrong.
 *
 * Prisma answers a refused connection with `P1001`/`P1017` or, through the pg driver
 * adapter, with the socket's own `ECONNREFUSED`. None of these say anything about the
 * query, so the caller can only wait for the database and try later.
 */
const UNREACHABLE = new Set([
  'P1000', // authentication failed
  'P1001', // cannot reach the database server
  'P1002', // reached it, and it timed out
  'P1017', // the server closed the connection
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'ETIMEDOUT',
]);

export function isDatabaseUnreachable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && UNREACHABLE.has(code);
}
