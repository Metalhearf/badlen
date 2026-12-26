import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../prisma/db';
import { AuthService } from './auth.service';
import type { MailService } from '../mail/mail.service';

/**
 * A stolen refresh token, renewed in a loop while its owner signs the other devices out.
 * Renewing spends the old row and then inserts its successor; a sweep that lands between
 * the two cannot see the successor, which then outlives the sweep (security audit of
 * 26 December 2026, group "revocation"). One connection cannot interleave two statements,
 * so it is proved against a server, and by repetition: every trial that fails is a
 * successor that survived, and a passing run has none.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes. From the repository root, with a
 * port and a container name of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-cred -e POSTGRES_USER=cred -e POSTGRES_PASSWORD=cred \
 *     -e POSTGRES_DB=cred -p 55439:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://cred:cred@127.0.0.1:55439/cred?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma db migrate
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/auth/credential-revocation.live.test.ts
 *
 *   docker rm -fv badlen-db-cred
 */
const LIVE_DB_URL = process.env.LIVE_DB_URL;
const TRIALS = 150;

describe.skipIf(!LIVE_DB_URL)('renewing a session while the owner revokes the others', () => {
  let db: Db;
  let auth: AuthService;
  const userIds: string[] = [];

  beforeAll(() => {
    db = openDatabase(LIVE_DB_URL!);
    const config = { get: (key: string) => (key === 'REFRESH_TOKEN_TTL_DAYS' ? 7 : 'http://x') };
    const jwt = { signAsync: () => Promise.resolve('access') };
    auth = new AuthService(db, jwt as never, config as never, {} as never, {} as MailService);
  });

  afterAll(async () => {
    if (userIds.length) {
      await db.orm.public.User.where((u) => u.id.in(userIds)).deleteAll();
    }
    await db?.close();
  });

  it('leaves no live session behind once the revocation has returned', async () => {
    const survivors: number[] = [];
    for (let trial = 0; trial < TRIALS; trial++) {
      const user = await db.orm.public.User.create({
        email: `cred${trial}-${Date.now()}@example.test`,
        username: `cred${trial}-${Date.now()}`,
        passwordHash: 'x',
      });
      userIds.push(user.id);
      let token = (await auth.issueTokens(user.id)).refreshToken;

      let revoked = false;
      const thief = (async () => {
        while (!revoked) {
          const next = await auth.rotate(token).catch(() => null);
          if (next) token = next.refreshToken;
        }
        // One more after the sweep returned: a straggler already in flight.
        await auth.rotate(token).catch(() => null);
      })();
      await new Promise((r) => setTimeout(r, trial % 7));
      await auth.revokeOtherSessions(user.id);
      revoked = true;
      await thief;

      const { live } = await db.orm.public.RefreshToken.where({
        userId: user.id,
        revokedAt: null,
      }).aggregate((a) => ({ live: a.count() }));
      if (live > 0) survivors.push(trial);
    }
    expect(survivors, 'trials that left a live session after the revocation').toEqual([]);
  }, 120_000);
});
