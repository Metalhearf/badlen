import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/**
 * The one statement that empties an address nobody can vouch for, against a real
 * PostgreSQL.
 *
 * `session-ip.test.ts` proves the half that belongs to the code: from now on the recorded
 * address is the connection's, or the entry a declared proxy wrote, and never the client's
 * invention. It says nothing about the rows already in a database when that lands, and
 * those are the rows a reader is looking at today. Repairing them is impossible, so the
 * migration drops the claim instead, and what has to hold about it is exactly two things:
 * the address goes, and the session does not. A test against a fake Prisma could assert
 * neither, since the statement is SQL and PostgreSQL is what runs it.
 *
 * The statement is read out of the file that carried it rather than retyped here. A second
 * copy would agree with itself forever and prove nothing about the one that ran on the
 * maintainer's database and on every self-hoster's. That file left `prisma/migrations` when
 * the history was flattened into `0_init` and lives in `prisma/retired-backfills`: no
 * database created from now on runs it, and every database created before that day did.
 *
 * Ignored until `LIVE_DB_URL` is set. From the repository root, with a free port and a
 * container of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-session-ip -e POSTGRES_USER=sip \
 *     -e POSTGRES_PASSWORD=sip -e POSTGRES_DB=sip -p 55486:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://sip:sip@127.0.0.1:55486/sip?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/auth/session-ip.live.test.ts
 *
 *   docker rm -fv badlen-db-session-ip
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

const MIGRATION = join(
  __dirname,
  '../../prisma/retired-backfills/20260815090000_session_ip_unverifiable.sql',
);

/**
 * The statement as it shipped, narrowed to this test's own user on the way out: it rewrites
 * the whole table by design, and a live database holds other suites' rows. The migration
 * carries a `WHERE` of its own, so the scoping is an `AND` and never quietly replaces it.
 */
function shippedStatement(): string {
  const sql = readFileSync(MIGRATION, 'utf8');
  const from = sql.indexOf('UPDATE "RefreshToken"');
  expect(from, 'the migration still carries its statement').toBeGreaterThan(-1);
  const statement = sql.slice(from, sql.indexOf(';', from));
  expect(statement, 'the statement still empties the address').toMatch(/SET\s+"ip"\s*=\s*NULL/);
  return `${statement} ${/\bWHERE\b/.test(statement) ? 'AND' : 'WHERE'} "userId" = $1`;
}

/**
 * Sessions as the old code would have left them: an address it read off the first hop of
 * the header, which is to say an address the party signing in chose. One of them is the
 * owner's own, which is the whole defect: on screen the two were the same line.
 */
const SESSIONS = [
  { tag: 'owner', ip: '203.0.113.4', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' },
  { tag: 'intruder-wearing-the-owners-address', ip: '203.0.113.4', userAgent: 'Mozilla/5.0' },
  { tag: 'intruder-inventing-one', ip: '9.9.9.9', userAgent: 'curl/8.14.1' },
  // Already signed out. Nothing lists it, and it is emptied all the same rather than
  // reasoned about: a statement with fewer conditions is a statement with fewer mistakes.
  { tag: 'revoked', ip: '198.51.100.66', userAgent: null, revoked: true },
];

let prisma: PrismaClient;
let userId = '';

beforeAll(async () => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  const user = await prisma.user.create({
    data: {
      email: `sip-${process.pid}@example.test`,
      passwordHash: 'x',
      username: `s${process.pid}`,
    },
  });
  userId = user.id;
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe.skipIf(!LIVE_DB_URL)("L'adresse invérifiable des sessions déjà ouvertes", () => {
  it("vide l'adresse et laisse la session debout", async () => {
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);
    await prisma.refreshToken.createMany({
      data: SESSIONS.map((s) => ({
        userId,
        tokenHash: `sip-${process.pid}-${s.tag}`,
        expiresAt,
        revokedAt: s.revoked ? new Date() : null,
        userAgent: s.userAgent,
        ip: s.ip,
      })),
    });

    await prisma.$executeRawUnsafe(shippedStatement(), userId);

    const rows = await prisma.refreshToken.findMany({
      where: { userId },
      select: { tokenHash: true, ip: true, userAgent: true, revokedAt: true, expiresAt: true },
      orderBy: { tokenHash: 'asc' },
    });

    expect(rows).toHaveLength(SESSIONS.length);
    // The claim is gone from every one of them, the revoked one included.
    expect(rows.map((r) => r.ip)).toEqual(SESSIONS.map(() => null));
    // And nothing else moved: the reader is still signed in on every device they were, the
    // list still names each one, and the one that was already signed out still is. This is
    // the assertion that separates emptying the field from revoking the session, which was
    // the other way to stop the screen lying and is not the one that shipped.
    const byHash = new Map(rows.map((r) => [r.tokenHash, r]));
    for (const s of SESSIONS) {
      const row = byHash.get(`sip-${process.pid}-${s.tag}`);
      expect(row, `${s.tag} is still listed`).toBeDefined();
      expect(row!.userAgent).toBe(s.userAgent);
      expect(row!.expiresAt.getTime()).toBe(expiresAt.getTime());
      expect(row!.revokedAt === null).toBe(!s.revoked);
    }
  });

  it("n'a plus rien à faire au second passage", async () => {
    // The statement's own WHERE is what makes it cheap to run twice, and a deploy that
    // replays it must not start writing dead tuples over rows it already emptied.
    const affected = await prisma.$executeRawUnsafe(shippedStatement(), userId);
    expect(affected).toBe(0);
  });
});
