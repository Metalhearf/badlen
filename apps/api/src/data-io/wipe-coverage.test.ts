// @vitest-environment node
import { beforeAll, describe, it, expect } from 'vitest';
import { cheapHash } from '../common/cheap-hash';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuthService } from '../auth/auth.service';
import { emptyDatabase, type ModelName, type TestDatabase } from '../common/test-db';
import { WipeService } from './wipe.service';
import { KEPT, NEITHER, WIPED, deletedByHand } from './wipe-inventory';

/**
 * What `DELETE /data/financial` takes away, model by model, held against the schema and
 * then against the service itself.
 *
 * Two readings, and the second is the one the quality review bought. This file used to
 * check the service by looking for the text of each call in wipe.service.ts: commenting
 * out the line that deletes the goals left the text in the file, so the erasure stopped
 * taking a reader's goals and all 1 793 tests of this API stayed green. The route is run
 * here instead, against the in-process PostgreSQL of common/test-db.ts, and every model
 * the inventory says goes by hand is asked to be empty afterwards.
 *
 * The six models carried by the schema's cascades are not seeded here: that half is
 * proved against a PostgreSQL server in common/tenant-isolation.live.test.ts.
 */

const ALICE = 'user-alice';
const BOB = 'user-bob';
const PASSWORD = 'saumon-quai-1867-bd';

/** External collaborators this route never reaches. */
const unreachable = null as never;
const secrets = {
  encrypt: () => ({ ciphertext: 'c', iv: 'i', authTag: 't' }),
  decrypt: () => 'secret',
} as never;

function schemaModels(): string[] {
  const schema = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');
  return [...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]!);
}

/**
 * One row in every table the service names itself, for each of the two readers.
 *
 * Both of them, and that is not a detail: a delete written without its `userId` is
 * invisible on a table where the neighbour owns nothing, so the fixture rather than the
 * assertion is what decides whether this file can see the defect at all.
 */
async function world(hash: string) {
  const db = await emptyDatabase();
  const pair = <T extends Record<string, unknown>>(make: (user: string, tag: string) => T) => [
    make(ALICE, 'alice'),
    make(BOB, 'bob'),
  ];
  await db.seed(
    'User',
    pair((userId, tag) => ({
      id: userId,
      email: `${tag}@example.test`,
      username: tag,
      role: 'user',
      isDemo: false,
      passwordHash: hash,
      investorProfile: { salary: 3000, fixedExpenses: 1200, taxRate: 30 },
    })),
  );
  await db.seed(
    'Account',
    pair((userId, tag) => ({
      id: `acc-${tag}`,
      userId,
      name: 'PEA',
      type: 'pea',
      currency: 'EUR',
    })),
  );
  await db.seed(
    'Asset',
    pair((userId, tag) => ({ id: `asset-${tag}`, userId, name: 'ETF', kind: 'etf' })),
  );
  await db.seed(
    'Category',
    pair((userId, tag) => ({ id: `cat-${tag}`, userId, name: 'Courses', parentId: null })),
  );
  await db.seed(
    'CategoryRule',
    pair((userId, tag) => ({ id: `rule-${tag}`, userId, categoryId: `cat-${tag}`, pattern: 'x' })),
  );
  await db.seed(
    'NetWorthSnapshot',
    pair((userId, tag) => ({
      id: `snap-${tag}`,
      userId,
      date: new Date('2026-01-01'),
      gross: '1',
      liabilities: '0',
      net: '1',
    })),
  );
  await db.seed(
    'Credential',
    pair((userId, tag) => ({
      id: `cred-${tag}`,
      userId,
      provider: 'moralis',
      ciphertext: 'c',
      iv: 'i',
      authTag: 't',
    })),
  );
  await db.seed(
    'Goal',
    pair((userId, tag) => ({
      id: `goal-${tag}`,
      userId,
      kind: 'project',
      name: 'Vacances',
      targetAmount: '3000.00',
      accountIds: [`acc-${tag}`],
    })),
  );
  // The two tables the erasure must leave alone, one row each, for the same reason.
  await db.seed(
    'ApiKey',
    pair((userId, tag) => ({
      id: `key-${tag}`,
      userId,
      name: 'cli',
      keyHash: `h-${tag}`,
      prefix: 'sk_a1b2c3',
    })),
  );
  await db.seed(
    'CourseProgress',
    pair((userId, tag) => ({ id: `course-${tag}`, userId, lessons: { done: ['s1'] } })),
  );
  await db.seed(
    'UserAchievement',
    pair((userId, tag) => ({ id: `ach-${tag}`, userId, key: 'first_account' })),
  );
  await db.seed(
    'LifeEvent',
    pair((userId, tag) => ({
      id: `event-${tag}`,
      userId,
      type: 'family.marriage',
      startsOn: new Date('2026-01-01'),
    })),
  );
  return db;
}

/** One reader's rows of a model, read past the client: a model's table bears its name. */
const rowsOf = (db: TestDatabase, model: string, userId: string) =>
  db.sql(`SELECT * FROM "${model}" WHERE "userId" = $1`, [userId]);

const wipe = ({ db }: TestDatabase) =>
  new WipeService(db, new AuthService(db, unreachable, unreachable, secrets, unreachable), secrets);

describe('what an erasure takes, and what it leaves', () => {
  let hash: string;

  beforeAll(async () => {
    // Argon2 is deliberately expensive, so the hash is computed once for the file.
    hash = await cheapHash(PASSWORD);
  });

  it('files exactly the models the schema declares', () => {
    const declared = [...Object.keys(WIPED), ...Object.keys(KEPT), ...Object.keys(NEITHER)];
    expect(declared.sort()).toEqual(schemaModels().sort());
    // On exactly one of the three lists, never two.
    expect(declared).toHaveLength(new Set(declared).size);
  });

  it('gives a written reason for each model, on both sides of the line', () => {
    for (const [model, reason] of [
      ...Object.entries(WIPED),
      ...Object.entries(KEPT),
      ...Object.entries(NEITHER),
    ]) {
      expect(reason.length, model).toBeGreaterThan(20);
    }
  });

  it('really empties every table the inventory says it takes by hand', async () => {
    const db = await world(hash);
    const models = deletedByHand();
    // A fixture missing a table would pass the loop below in silence.
    for (const model of models) expect(await rowsOf(db, model, ALICE), model).toHaveLength(1);

    await wipe(db).wipeFinancialData(ALICE, PASSWORD);

    for (const model of models) {
      expect(await rowsOf(db, model, ALICE), model).toEqual([]);
      // And the neighbour's row is still there, which is what catches a delete written
      // without its `userId`.
      expect(await rowsOf(db, model, BOB), model).toHaveLength(1);
    }
  });

  it('leaves every table the inventory says it keeps', async () => {
    const db = await world(hash);
    // Four of the six: `User` has its own test below, and `RefreshToken` is not in
    // this fixture. Each name is checked against KEPT rather than trusted, so a model
    // moved to the other list cannot leave this loop asserting nothing.
    const kept: ModelName[] = ['ApiKey', 'CourseProgress', 'UserAchievement', 'LifeEvent'];
    for (const model of kept) expect(Object.keys(KEPT), model).toContain(model);

    await wipe(db).wipeFinancialData(ALICE, PASSWORD);

    for (const model of kept) expect(await rowsOf(db, model, ALICE), model).toHaveLength(1);
  });

  /**
   * The one place the schema cannot sort it for us.
   *
   * `investorProfile` is a column of `User`, and the rule "the User row stays" would keep
   * it. What it holds is the salary, the fixed expenses and the tax rate: hand-typed, the
   * most personal financial figures in the account, and the first thing named when this
   * was asked for. So the row stays and this column goes, and the columns beside it that
   * say who the reader is are never in the same write.
   */
  it('clears the investor questionnaire, and nothing else of the User row', async () => {
    const db = await world(hash);
    const { User } = db.db.orm.public;
    const before = (await User.where({ id: ALICE }).first())!;

    await wipe(db).wipeFinancialData(ALICE, PASSWORD);

    const after = (await User.where({ id: ALICE }).first())!;
    expect(after.investorProfile).not.toEqual(before.investorProfile);
    expect(JSON.stringify(after.investorProfile ?? null)).not.toContain('salary');
    for (const column of ['email', 'passwordHash', 'role', 'isDemo'] as const)
      expect(after[column], column).toEqual(before[column]);
    // And the neighbour's questionnaire is untouched.
    expect((await User.where({ id: BOB }).first())!.investorProfile).toEqual(
      before.investorProfile,
    );
  });
});
