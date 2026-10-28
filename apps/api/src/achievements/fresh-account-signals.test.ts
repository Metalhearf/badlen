import { describe, it, expect } from 'vitest';
import { AchievementsService, type AchievementsResponse } from './achievements.service';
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
 * the sequence is the one a fresh reader actually walks: first read (the welcome, and
 * nothing else), the action, the read that follows it, then the celebration being marked
 * shown. Every key of the registry goes through it, so a signal added tomorrow is
 * carried through the whole path or fails here.
 */

interface Row {
  key: string;
  unlockedAt: Date;
  seenAt: Date | null;
}

/**
 * A user with no rows at all: the account that has just been created. `daysOld` moves
 * the registration date back, which is the one thing that tells this account apart from
 * an old one whose reader is opening the list for the first time.
 */
function freshAccount(opts: { isDemo?: boolean; daysOld?: number } = {}) {
  const rows: Row[] = [];
  const zero = () => Promise.resolve(0);

  const prisma = {
    user: {
      findUnique: () =>
        Promise.resolve({
          isDemo: opts.isDemo ?? false,
          createdAt: new Date(Date.now() - (opts.daysOld ?? 0) * 86_400_000),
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
    courseProgress: { findUnique: () => Promise.resolve(null) },
    lifeEvent: { count: zero },
    goal: { count: zero },
    netWorthSnapshot: {
      aggregate: () => Promise.resolve({ _min: { date: null }, _max: { date: null } }),
    },
  };

  return { service: new AchievementsService(prisma as never), rows };
}

const stateOf = (res: AchievementsResponse, key: string) =>
  res.tiers.flatMap((t) => t.achievements).find((a) => a.key === key)!;

describe('a signal on a fresh account, from report to celebration', () => {
  for (const key of [...SIGNAL_KEYS].sort()) {
    it(`${key}: reported, it is earned, announced once, then silent`, async () => {
      const { service, rows } = freshAccount();

      // First read of a brand-new account. Only "you are here" is earned, and it is
      // marked seen straight away rather than greeting the reader with a card.
      const before = await service.build('u1');
      expect(stateOf(before, key).done).toBe(false);
      // The one thing being here earns, and on an account registered a minute ago it is
      // announced rather than filed away: it is the only celebration that means anything
      // on day one. The browser shows it and marks it shown, as it does for any other.
      expect(before.unseen).toEqual(['account_created']);
      await service.markSeen('u1', before.unseen);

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

  it('a repeated signal keeps its first date and is not celebrated again', async () => {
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

  /**
   * Who gets the first card, and who is spared the burst.
   *
   * `build` writes `seenAt` on the batch it observes first so that a reader installing
   * over years of data is not greeted by a dozen retroactive celebrations. A genuinely
   * new account walked that same path, so "Créer votre compte" was never celebrated on
   * the one day it would have meant something. The registration date is what tells the
   * two apart, and it is the only thing that can: both have an empty table.
   */
  describe('the first read, by the age of the account', () => {
    it('celebrates the first milestone of an account just created', async () => {
      const { service, rows } = freshAccount();

      const res = await service.build('u1');

      expect(res.unseen).toEqual(['account_created']);
      // Tier 1, which is the tier the welcome belongs to and the only one a brand-new
      // account can have earned anything in.
      expect(stateOf(res, 'account_created').done).toBe(true);
      expect(res.tiers.find((t) => t.tier === 1)?.done).toBe(1);
      expect(rows.find((r) => r.key === 'account_created')?.seenAt).toBe(null);

      // Announced once, then quiet: a welcome that came back on every read would be
      // the burst it replaces.
      await service.markSeen('u1', res.unseen);
      expect((await service.build('u1')).unseen).toEqual([]);
    });

    it('celebrates nothing retroactive on an old account read for the first time', async () => {
      const { service, rows } = freshAccount({ daysOld: 400 });

      const res = await service.build('u1');

      expect(stateOf(res, 'account_created').done).toBe(true);
      expect(res.unseen).toEqual([]);
      expect(rows.find((r) => r.key === 'account_created')?.seenAt).not.toBe(null);
    });

    /**
     * The second failure question 52 names, and it was a row count doing the deciding:
     * `record` writes a row before `build` has ever run when the reader picks a theme on
     * their way in, and the first read then counted that row as proof of an earlier one
     * and let the whole retroactive burst through. A first read is now what a stored
     * derived key answers, and only `build` writes one of those.
     */
    it('does not restart the burst when a signal arrives before the very first read', async () => {
      const { service } = freshAccount({ daysOld: 400 });

      await service.record('u1', 'theme_picked');
      const res = await service.build('u1');

      // The theme was picked a second ago, so it is announced. The past the same read
      // discovers is not: it is exactly what the burst was made of.
      expect(res.unseen).toEqual(['theme_picked']);
      expect(stateOf(res, 'account_created').done).toBe(true);
    });
  });

  it('a reset makes the signals earnable again, celebration included', async () => {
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
