// @vitest-environment node
import { beforeAll, describe, it, expect } from 'vitest';
import * as argon2 from 'argon2';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuthService } from '../auth/auth.service';
import { FakePrisma } from '../common/fake-prisma';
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
 * here instead, against a Prisma double that applies `where` the way the database does,
 * and every model the inventory says goes by hand is asked to be empty afterwards.
 *
 * What the double cannot say is the cascades: a referential action does not exist in one,
 * so the six models carried by the schema are still standing here. That half is proved
 * against a real PostgreSQL in common/tenant-isolation.live.test.ts.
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
 * Both of them, and that is not a detail: a `deleteMany` written without its `userId` is
 * invisible on a table where the neighbour owns nothing, so the fixture rather than the
 * assertion is what decides whether this file can see the defect at all.
 */
function world(hash: string) {
  const db = new FakePrisma();
  const pair = <T extends Record<string, unknown>>(make: (user: string, tag: string) => T) => [
    make(ALICE, 'alice'),
    make(BOB, 'bob'),
  ];
  db.seed(
    'user',
    pair((userId, tag) => ({
      id: userId,
      email: `${tag}@example.test`,
      role: 'user',
      isDemo: false,
      passwordHash: hash,
      investorProfile: { salary: 3000, fixedExpenses: 1200, taxRate: 30 },
    })),
  );
  db.seed(
    'account',
    pair((userId, tag) => ({
      id: `acc-${tag}`,
      userId,
      name: 'PEA',
      type: 'pea',
      currency: 'EUR',
    })),
  );
  db.seed(
    'asset',
    pair((userId, tag) => ({ id: `asset-${tag}`, userId, name: 'ETF', kind: 'etf' })),
  );
  db.seed(
    'category',
    pair((userId, tag) => ({ id: `cat-${tag}`, userId, name: 'Courses', parentId: null })),
  );
  db.seed(
    'categoryRule',
    pair((userId, tag) => ({ id: `rule-${tag}`, userId, categoryId: `cat-${tag}`, pattern: 'x' })),
  );
  db.seed(
    'netWorthSnapshot',
    pair((userId, tag) => ({ id: `snap-${tag}`, userId, date: new Date('2026-01-01'), net: '1' })),
  );
  db.seed(
    'credential',
    pair((userId, tag) => ({
      id: `cred-${tag}`,
      userId,
      provider: 'moralis',
      ciphertext: 'c',
      iv: 'i',
      authTag: 't',
    })),
  );
  db.seed(
    'goal',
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
  db.seed(
    'apiKey',
    pair((userId, tag) => ({ id: `key-${tag}`, userId, name: 'cli', hash: 'h' })),
  );
  db.seed(
    'courseProgress',
    pair((userId, tag) => ({ id: `course-${tag}`, userId, sectionId: 's1' })),
  );
  db.seed(
    'userAchievement',
    pair((userId, tag) => ({ id: `ach-${tag}`, userId, key: 'first_account' })),
  );
  db.seed(
    'lifeEvent',
    pair((userId, tag) => ({ id: `event-${tag}`, userId, type: 'family.marriage' })),
  );
  return db;
}

/** `rows` is typed by the double's own model union; the inventory speaks plain strings. */
type Model = Parameters<FakePrisma['rows']>[0];
const rowsOf = (db: FakePrisma, delegate: string) => db.rows(delegate as Model);

const wipe = (db: FakePrisma) =>
  new WipeService(
    db.client(),
    new AuthService(db.client(), unreachable, unreachable, secrets, unreachable),
    secrets,
  );

describe('what an erasure takes, and what it leaves', () => {
  let hash: string;

  beforeAll(async () => {
    // Argon2 is deliberately expensive, so the hash is computed once for the file.
    hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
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
    const db = world(hash);
    const delegates = deletedByHand();
    // A fixture missing a table would pass the loop below in silence.
    for (const delegate of delegates)
      expect(
        rowsOf(db, delegate).filter((r) => r.userId === ALICE),
        delegate,
      ).toHaveLength(1);

    await wipe(db).wipeFinancialData(ALICE, PASSWORD);

    for (const delegate of delegates) {
      expect(
        rowsOf(db, delegate).filter((r) => r.userId === ALICE),
        delegate,
      ).toEqual([]);
      // And the neighbour's row is still there, which is what catches a `deleteMany`
      // written without its `where`.
      expect(
        rowsOf(db, delegate).filter((r) => r.userId === BOB),
        delegate,
      ).toHaveLength(1);
    }
  });

  it('leaves every table the inventory says it keeps', async () => {
    const db = world(hash);
    // Four of the six: `User` has its own test below, and `RefreshToken` is not in
    // this fixture. Each name is checked against KEPT rather than trusted, so a model
    // moved to the other list cannot leave this loop asserting nothing.
    const kept = ['apiKey', 'courseProgress', 'userAchievement', 'lifeEvent'];
    const delegates = Object.keys(KEPT).map((m) => m[0]!.toLowerCase() + m.slice(1));
    for (const delegate of kept) expect(delegates, delegate).toContain(delegate);

    await wipe(db).wipeFinancialData(ALICE, PASSWORD);

    for (const delegate of kept)
      expect(
        rowsOf(db, delegate).filter((r) => r.userId === ALICE),
        delegate,
      ).toHaveLength(1);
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
    const db = world(hash);
    const before = { ...db.rows('user').find((r) => r.id === ALICE)! };

    await wipe(db).wipeFinancialData(ALICE, PASSWORD);

    const after = db.rows('user').find((r) => r.id === ALICE)!;
    // `Prisma.DbNull` and not `null`, which Prisma reads as "leave the column alone" on a
    // nullable Json field: the plain literal would have kept the salary.
    expect(after.investorProfile).not.toEqual(before.investorProfile);
    expect(JSON.stringify(after.investorProfile ?? null)).not.toContain('salary');
    for (const column of ['email', 'passwordHash', 'role', 'isDemo'])
      expect(after[column], column).toEqual(before[column]);
    // And the neighbour's questionnaire is untouched.
    expect(db.rows('user').find((r) => r.id === BOB)!.investorProfile).toEqual(
      before.investorProfile,
    );
  });
});
