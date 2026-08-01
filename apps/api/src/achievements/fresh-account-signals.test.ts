import { describe, it, expect } from 'vitest';
import { AchievementsService } from './achievements.service';
import { SIGNAL_KEYS } from './registry';

/**
 * A fresh account, one signal key at a time, from the report to the celebration.
 *
 * The other suite drives the service with rows handed to it ready-made, which proves
 * how a stored unlock is read but not that reporting one produces the stored row in
 * the state the celebration needs. Three things have to line up and each is written
 * somewhere else: `record` has to store the row without a seen date, `build` has to
 * treat a signal as done because the row exists, and the same read has to list it in
 * `unseen`, which is the only thing AchievementToasts announces from.
 *
 * So the rows here are a real little table the service writes to and reads back, and
 * the sequence is the one a fresh reader actually walks: first read (nothing to
 * celebrate), the action, the read that follows it, then the celebration being marked
 * shown. Every key of the registry goes through it, so a signal added tomorrow is
 * carried through the whole path or fails here.
 */

interface Row {
  key: string;
  unlockedAt: Date;
  seenAt: Date | null;
}

/** A user with no rows at all: the account that has just been created. */
function freshAccount(opts: { isDemo?: boolean } = {}) {
  const rows: Row[] = [];
  const zero = () => Promise.resolve(0);

  const prisma = {
    user: {
      findUnique: () =>
        Promise.resolve({
          isDemo: opts.isDemo ?? false,
          createdAt: new Date(),
          investorProfile: null,
          totpEnabled: false,
        }),
    },
    userAchievement: {
      findMany: () => Promise.resolve(rows.map((r) => ({ ...r }))),
      createMany: ({ data }: { data: Row[] }) => {
        for (const r of data) if (!rows.some((x) => x.key === r.key)) rows.push({ ...r });
        return Promise.resolve({ count: data.length });
      },
      upsert: ({ create }: { create: { key: string } }) => {
        // The real column defaults: dated now, never seen.
        if (!rows.some((x) => x.key === create.key)) {
          rows.push({ key: create.key, unlockedAt: new Date(), seenAt: null });
        }
        return Promise.resolve({});
      },
      updateMany: ({ where }: { where: { key?: { in: string[] } } }) => {
        for (const r of rows) {
          if (r.seenAt === null && (!where.key || where.key.in.includes(r.key))) {
            r.seenAt = new Date();
          }
        }
        return Promise.resolve({ count: 0 });
      },
      deleteMany: () => Promise.resolve({ count: rows.splice(0).length }),
    },
    account: { count: zero },
    transaction: { count: zero },
    categoryRule: { count: zero },
    category: { count: zero },
    netWorthSnapshot: {
      aggregate: () => Promise.resolve({ _min: { date: null }, _max: { date: null } }),
    },
  };

  return { service: new AchievementsService(prisma as never), rows };
}

const stateOf = (
  res: { tiers: { achievements: { key: string; done: boolean }[] }[] },
  key: string,
) => res.tiers.flatMap((t) => t.achievements).find((a) => a.key === key)!;

describe('un signal sur un compte neuf, du rapport a la celebration', () => {
  for (const key of [...SIGNAL_KEYS].sort()) {
    it(`${key} : rapporte, il est acquis, annonce une fois, puis se tait`, async () => {
      const { service, rows } = freshAccount();

      // First read of a brand-new account. Only "you are here" is earned, and it is
      // marked seen straight away rather than greeting the reader with a card.
      const before = await service.build('u1');
      expect(stateOf(before, key).done).toBe(false);
      expect(before.unseen).toEqual([]);

      await service.record('u1', key);
      expect(rows.find((r) => r.key === key)?.seenAt).toBe(null);

      const after = await service.build('u1');
      expect(stateOf(after, key).done).toBe(true);
      expect(stateOf(after, key).unlockedAt).not.toBe(null);
      // The celebration announces exactly this key, and the count moved by one.
      expect(after.unseen).toEqual([key]);
      expect(after.done).toBe(before.done + 1);

      // Once the card has been shown, the next read stays quiet.
      await service.markSeen('u1', after.unseen);
      const later = await service.build('u1');
      expect(stateOf(later, key).done).toBe(true);
      expect(later.unseen).toEqual([]);
    });
  }

  it('un signal repete garde sa premiere date et ne se recelebre pas', async () => {
    const { service, rows } = freshAccount();
    await service.build('u1');
    await service.record('u1', 'theme_picked');
    const first = rows.find((r) => r.key === 'theme_picked')!.unlockedAt;

    const res = await service.build('u1');
    await service.markSeen('u1', res.unseen);
    await service.record('u1', 'theme_picked');

    expect(rows.find((r) => r.key === 'theme_picked')!.unlockedAt).toBe(first);
    expect((await service.build('u1')).unseen).toEqual([]);
  });

  it('une remise a zero rend les signaux regagnables, celebration comprise', async () => {
    const { service } = freshAccount();
    await service.build('u1');
    await service.record('u1', 'tool_used');
    await service.markSeen('u1', (await service.build('u1')).unseen);

    await service.reset('u1');
    // The derived criteria come back on their own, so the account is never left
    // owing a step; the reported fact is the one that really goes.
    const afterReset = await service.build('u1');
    expect(stateOf(afterReset, 'tool_used').done).toBe(false);

    await service.record('u1', 'tool_used');
    expect((await service.build('u1')).unseen).toContain('tool_used');
  });
});
