import { describe, it, expect, beforeAll } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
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

/** The two `where` shapes the deletion policy asks for, on an in-memory table. */
function matches(row: Row, where: Record<string, unknown>): boolean {
  if (typeof where.role === 'string' && row.role !== where.role) return false;
  if (typeof where.isDemo === 'boolean' && row.isDemo !== where.isDemo) return false;
  const id = where.id as { not?: string } | undefined;
  if (id?.not !== undefined && row.id === id.not) return false;
  return true;
}

function makeService(rows: Row[], meanwhile?: () => void) {
  const deleted: string[] = [];
  const prisma: Record<string, unknown> = {
    $executeRaw: () => Promise.resolve(0),
    // The locked read of `refuseLastAdmin`: the real administrators.
    $queryRaw: () => Promise.resolve(rows.filter((r) => r.role === 'admin' && !r.isDemo)),
    $transaction: (run: (tx: unknown) => Promise<unknown>) => run(prisma),
    // Read for the bank sessions a deletion closes; none of these readers has one.
    account: {
      findMany: () => {
        meanwhile?.();
        return Promise.resolve([]);
      },
    },
    user: {
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(rows.find((r) => r.id === where.id) ?? null),
      count: ({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(rows.filter((r) => matches(r, where)).length),
      delete: ({ where }: { where: { id: string } }) => {
        const i = rows.findIndex((r) => r.id === where.id);
        deleted.push(where.id);
        rows.splice(i, 1);
        return Promise.resolve({ id: where.id });
      },
    },
  };
  // jwt, config and secrets are untouched by the deletion paths.
  const service = new AuthService(
    prisma as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, deleted };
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
    const { service, deleted } = makeService([
      admin({ id: 'a1' }),
      user({ id: 'u2', username: 'bill' }),
    ]);
    await expect(service.accountDeletion('a1')).resolves.toEqual({
      allowed: false,
      blockedBy: 'lastAdmin',
      lastRealUser: false,
    });
    await expect(service.deleteAccount('a1', PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
    expect(deleted).toEqual([]);
  });

  it('allows the sole real user, administrator or not, and really deletes', async () => {
    const { service, deleted } = makeService([admin({ id: 'a1' })]);
    await expect(service.accountDeletion('a1')).resolves.toEqual({
      allowed: true,
      lastRealUser: true,
    });
    await service.deleteAccount('a1', PASSWORD);
    expect(deleted).toEqual(['a1']);
  });

  it('allows the last administrator when the only other account is the demonstration', async () => {
    const { service, deleted } = makeService([admin({ id: 'a1' }), demo()]);
    await expect(service.accountDeletion('a1')).resolves.toEqual({
      allowed: true,
      lastRealUser: true,
    });
    await service.deleteAccount('a1', PASSWORD);
    expect(deleted).toEqual(['a1']);
  });

  // The demonstration account is not a real administrator either: it
  // administers nothing, so its badge must not stand in for the last real one.
  it('still refuses when the only other administrator is the demonstration account', async () => {
    const { service, deleted } = makeService([
      admin({ id: 'a1' }),
      demo({ role: 'admin' }),
      user({ id: 'u2', username: 'bill' }),
    ]);
    await expect(service.deleteAccount('a1', PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
    expect(deleted).toEqual([]);
  });

  it('counts an account opened between the check and the deletion', async () => {
    const rows = [admin({ id: 'a1' })];
    const { service, deleted } = makeService(rows, () => {
      if (rows.length === 1) rows.push(user({ id: 'u2', username: 'bill' }));
    });
    await expect(service.deleteAccount('a1', PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
    expect(deleted).toEqual([]);
  });

  it('leaves an ordinary user free to go', async () => {
    const { service, deleted } = makeService([
      admin({ id: 'a1' }),
      user({ id: 'u2', username: 'bill' }),
    ]);
    await expect(service.accountDeletion('u2')).resolves.toEqual({
      allowed: true,
      lastRealUser: false,
    });
    await service.deleteAccount('u2', PASSWORD);
    expect(deleted).toEqual(['u2']);
  });

  it('refuses the demonstration account, as before', async () => {
    const { service, deleted } = makeService([demo(), user({ id: 'u2' })]);
    await expect(service.accountDeletion('demo')).resolves.toEqual({
      allowed: false,
      blockedBy: 'demo',
      lastRealUser: false,
    });
    await expect(service.deleteAccount('demo', PASSWORD)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(deleted).toEqual([]);
  });

  it('refuses before the password is looked at, and still checks it when allowed', async () => {
    const blocked = makeService([admin({ id: 'a1' }), user({ id: 'u2' })]);
    // A wrong password on a refused deletion answers the refusal, not "wrong password":
    // the reader must learn the decision without having typed anything.
    await expect(blocked.service.deleteAccount('a1', 'wrong')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const allowed = makeService([admin({ id: 'a1' })]);
    await expect(allowed.service.deleteAccount('a1', 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(allowed.deleted).toEqual([]);
  });
});
