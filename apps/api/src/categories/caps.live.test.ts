import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { openDatabase, type Db, type Tx } from '../prisma/db';
import { lockUserScope } from '../common/user-lock';
import { CategoriesService, CATEGORIES_MAX, PERSONAL_RULES_MAX } from './categories.service';

/**
 * Security audit of 26 December 2026, low findings: the rule cap and the category cap were
 * a count followed by an insert, so requests sent together all passed. One connection
 * cannot interleave them, so this runs against a server.
 *
 * Ignored until `LIVE_DB_URL` is set, since it writes; see credential-revocation.live.test.ts
 * for the container to start.
 */
const LIVE_DB_URL = process.env.LIVE_DB_URL;

describe.skipIf(!LIVE_DB_URL)('the caps on a reader’s categories and rules', () => {
  let db: Db;
  let svc: CategoriesService;
  const userIds: string[] = [];

  beforeAll(() => {
    db = openDatabase(LIVE_DB_URL!);
    svc = new CategoriesService(db);
  });

  afterAll(async () => {
    if (userIds.length) await db.orm.public.User.where((u) => u.id.in(userIds)).deleteAll();
    await db?.close();
  });

  const reader = async (tag: string) => {
    const user = await db.orm.public.User.create({
      email: `${tag}-${Date.now()}@example.test`,
      username: `${tag}-${Date.now()}`,
      passwordHash: 'x',
    });
    userIds.push(user.id);
    return user.id;
  };

  /**
   * Holds the reader's lock the way a request that is mid-way through its own count and
   * insert does, fills the allowance from inside it, and lets a second request run once it
   * ends: that one must count after the first, not beside it.
   */
  async function raceAgainstLockHolder(
    userId: string,
    scope: string,
    fill: (tx: Tx) => Promise<void>,
    request: () => Promise<unknown>,
  ) {
    let release!: () => void;
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    const ended = new Promise<void>((r) => (release = r));
    const holder = db.transaction(async (tx) => {
      await lockUserScope(tx, scope, userId);
      held();
      await ended;
      await fill(tx);
    });
    await holding;
    let settled = false;
    const second = request().then(
      () => 'created',
      (e: unknown) => e,
    );
    void second.then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 300));
    const early = settled;
    release();
    await holder;
    return { early, answer: await second };
  }

  it('makes a rule creation count after the one ahead of it, not beside it', async () => {
    const userId = await reader('rules');
    const category = await db.orm.public.Category.create({ userId, name: 'Courses' });
    await db.orm.public.CategoryRule.createAll(
      Array.from({ length: PERSONAL_RULES_MAX - 1 }, (_, i) => ({
        userId,
        pattern: `motif ${i}`,
        categoryId: category.id,
        priority: 0,
      })),
    );
    const { early, answer } = await raceAgainstLockHolder(
      userId,
      'rules',
      async (tx) => {
        await tx.orm.public.CategoryRule.create({
          userId,
          pattern: 'the last allowed',
          categoryId: category.id,
          priority: 0,
        });
      },
      () => svc.createRule(userId, 'one too many', category.id),
    );
    expect(early).toBe(false);
    expect(answer).toBeInstanceOf(BadRequestException);
    expect(await db.orm.public.CategoryRule.where({ userId }).all()).toHaveLength(
      PERSONAL_RULES_MAX,
    );
  });

  it('makes a category creation count after the one ahead of it, not beside it', async () => {
    const userId = await reader('categories');
    await db.orm.public.Category.createAll(
      Array.from({ length: CATEGORIES_MAX - 1 }, (_, i) => ({ userId, name: `existante ${i}` })),
    );
    const { early, answer } = await raceAgainstLockHolder(
      userId,
      'categories',
      async (tx) => {
        await tx.orm.public.Category.create({ userId, name: 'the last allowed' });
      },
      () => svc.create(userId, 'one too many'),
    );
    expect(early).toBe(false);
    expect(answer).toBeInstanceOf(BadRequestException);
    expect(await db.orm.public.Category.where({ userId }).all()).toHaveLength(CATEGORIES_MAX);
  });
});
