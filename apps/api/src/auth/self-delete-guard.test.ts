import { describe, it, expect, beforeAll, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { emptyDatabase } from '../common/test-db';
import { AuthService } from './auth.service';

/**
 * Deleting one's own account from Settings must not leave an instance other
 * people use with no administrator at all.
 *
 * The refusal is deliberately narrow: it fires only when someone else is left
 * behind. Alone on the instance, or with nothing but the demonstration account
 * for company, the deletion goes through, which is why the cases below check
 * that the row really is removed and not merely that no exception was raised. A
 * guard that blocks too much is a defect, not a precaution.
 */

interface Row {
  id: string;
  username: string;
  role: string;
  isDemo: boolean;
  passwordHash: string;
}

const PASSWORD = 'correct horse battery';
let hash: string;
beforeAll(async () => {
  hash = await cheapHash(PASSWORD);
});

/**
 * The readers in the database, and the service. `openedMeanwhile` signs up once the
 * advisory check has answered, before the deletion itself.
 */
async function makeService(rows: Row[], openedMeanwhile?: Row) {
  const { db, seed } = await emptyDatabase();
  // Two rows of a case may share a name, and the column is unique.
  const insert = (list: Row[]) =>
    seed(
      'User',
      list.map((r) => ({ ...r, email: `${r.id}@example.test`, username: `${r.username}-${r.id}` })),
    );
  await insert(rows);
  // jwt, config and secrets are untouched by the deletion paths.
  const service = new AuthService(db, {} as never, {} as never, {} as never, {} as never);
  if (openedMeanwhile) {
    const check = service.accountDeletion.bind(service);
    vi.spyOn(service, 'accountDeletion').mockImplementation(async (userId) => {
      const answer = await check(userId);
      await insert([openedMeanwhile]);
      return answer;
    });
  }
  /** The accounts still standing, by id. */
  const remaining = async () =>
    (
      await db.orm.public.User.orderBy((u) => u.id.asc())
        .select('id')
        .all()
    ).map((u) => u.id);
  return { service, remaining };
}

const user = (over: Partial<Row> = {}): Row => ({
  id: 'u1',
  username: 'ada',
  role: 'user',
  isDemo: false,
  passwordHash: hash,
  ...over,
});

const admin = (over: Partial<Row> = {}) => user({ role: 'admin', ...over });
const demo = (over: Partial<Row> = {}) =>
  user({ id: 'demo', username: 'demo', isDemo: true, ...over });

describe('deleting your own account as the last administrator', () => {
  it('refuses when other real users would be left with no administration', async () => {
    const { service, remaining } = await makeService([
      admin({ id: 'a1' }),
      user({ id: 'u2', username: 'bill' }),
    ]);
    await expect(service.accountDeletion('a1')).resolves.toEqual({
      allowed: false,
      blockedBy: 'lastAdmin',
      lastRealUser: false,
    });
    await expect(service.deleteAccount('a1', PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await remaining()).toEqual(['a1', 'u2']);
  });

  it('allows the sole real user, administrator or not, and really deletes', async () => {
    const { service, remaining } = await makeService([admin({ id: 'a1' })]);
    await expect(service.accountDeletion('a1')).resolves.toEqual({
      allowed: true,
      lastRealUser: true,
    });
    await service.deleteAccount('a1', PASSWORD);
    expect(await remaining()).toEqual([]);
  });

  it('allows the last administrator when the only other account is the demonstration', async () => {
    const { service, remaining } = await makeService([admin({ id: 'a1' }), demo()]);
    await expect(service.accountDeletion('a1')).resolves.toEqual({
      allowed: true,
      lastRealUser: true,
    });
    await service.deleteAccount('a1', PASSWORD);
    expect(await remaining()).toEqual(['demo']);
  });

  // The demonstration account is not a real administrator either: it
  // administers nothing, so its badge must not stand in for the last real one.
  it('still refuses when the only other administrator is the demonstration account', async () => {
    const { service, remaining } = await makeService([
      admin({ id: 'a1' }),
      demo({ role: 'admin' }),
      user({ id: 'u2', username: 'bill' }),
    ]);
    await expect(service.deleteAccount('a1', PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await remaining()).toEqual(['a1', 'demo', 'u2']);
  });

  it('counts an account opened between the check and the deletion', async () => {
    const { service, remaining } = await makeService(
      [admin({ id: 'a1' })],
      user({ id: 'u2', username: 'bill' }),
    );
    await expect(service.deleteAccount('a1', PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await remaining()).toEqual(['a1', 'u2']);
  });

  it('leaves an ordinary user free to go', async () => {
    const { service, remaining } = await makeService([
      admin({ id: 'a1' }),
      user({ id: 'u2', username: 'bill' }),
    ]);
    await expect(service.accountDeletion('u2')).resolves.toEqual({
      allowed: true,
      lastRealUser: false,
    });
    await service.deleteAccount('u2', PASSWORD);
    expect(await remaining()).toEqual(['a1']);
  });

  it('refuses the demonstration account, as before', async () => {
    const { service, remaining } = await makeService([demo(), user({ id: 'u2' })]);
    await expect(service.accountDeletion('demo')).resolves.toEqual({
      allowed: false,
      blockedBy: 'demo',
      lastRealUser: false,
    });
    await expect(service.deleteAccount('demo', PASSWORD)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(await remaining()).toEqual(['demo', 'u2']);
  });

  it('refuses before the password is looked at, and still checks it when allowed', async () => {
    const blocked = await makeService([admin({ id: 'a1' }), user({ id: 'u2' })]);
    // A wrong password on a refused deletion answers the refusal, not "wrong password":
    // the reader must learn the decision without having typed anything.
    await expect(blocked.service.deleteAccount('a1', 'wrong')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const allowed = await makeService([admin({ id: 'a1' })]);
    await expect(allowed.service.deleteAccount('a1', 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(await allowed.remaining()).toEqual(['a1']);
  });
});
