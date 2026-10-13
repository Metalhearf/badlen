import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { transactionSearchText } from '@badlen/shared';
import { PrismaClient } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { CategoriesService } from './categories.service';
import { isNonExpense } from './default-taxonomy';
import { TransactionsService } from '../transactions/transactions.service';

/**
 * The rename, against a real PostgreSQL, on the account the migration lands on.
 *
 * The defect this closes was found and proven live: the reader renamed `Logement` to
 * `Habitation`, the catch-up looked the category up by the French label its rules
 * carried, found nothing, made a second `Logement` beside the renamed one and filed the
 * operations into it. The reader asked for a rename and got a duplicate. A second
 * assertion of the same probe showed the other half: the catch-up wrote `Logement` while
 * `logement` existed, which the create route refuses, so "is this name taken" had two
 * implementations that disagreed.
 *
 * `transactions.service.test.ts` holds the decision against a fake. This holds the two
 * things a fake cannot:
 *
 * - The state a reader's database is actually in the moment after `migrate deploy`. The
 *   migration is additive and writes no value, so every existing category comes out of it
 *   with `seedKey` null, including the one the reader renamed months ago, whose name
 *   matches nothing any more. The first test puts a database in exactly that state and
 *   runs the catch-up on it.
 * - `@@unique([userId, seedKey])`, which is an index and not code: only PostgreSQL can
 *   say that two categories cannot claim one key, and that the readers' own categories,
 *   which carry no key at all, are not bound by it.
 *
 * Ignored until `LIVE_DB_URL` is set. From the repository root, with a free port and a
 * container of your own so the running instance is never touched:
 *
 *   docker run -d --name badlen-db-seed-keys -e POSTGRES_USER=sk -e POSTGRES_PASSWORD=sk \
 *     -e POSTGRES_DB=sk -p 55486:5432 postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://sk:sk@127.0.0.1:55486/sk?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_DB_URL=$LIVE_DB_URL pnpm exec vitest run src/categories/seed-keys.live.test.ts
 *
 *   docker rm -fv badlen-db-seed-keys
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;

let prisma: PrismaClient;
let categories: CategoriesService;
let transactions: TransactionsService;
const users: string[] = [];

beforeAll(() => {
  if (!LIVE_DB_URL) return;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });
  categories = new CategoriesService(prisma as unknown as PrismaService);
  transactions = new TransactionsService(prisma as unknown as PrismaService);
});

afterAll(async () => {
  if (!LIVE_DB_URL) return;
  for (const id of users) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  await prisma.$disconnect();
});

/**
 * A reader with the default tree, an account, and the two operations of the probe.
 *
 * `list` is what seeds the tree, which is how a real account gets it. `beforeColumn`
 * then clears every key, putting the account in the state `migrate deploy` leaves an
 * existing database in: the rows are the reader's, and nothing has established what they
 * are yet.
 */
async function reader(opts: { beforeColumn?: boolean; flat?: string[]; labels?: string[] } = {}) {
  const n = `${process.pid}-${users.length}`;
  const user = await prisma.user.create({
    data: { email: `sk-${n}@example.test`, passwordHash: 'x', username: `sk${n}` },
  });
  users.push(user.id);
  if (opts.flat) {
    // The account of a reader who signed up before the tree existed: top-level names
    // only, no children anywhere, and no key. `list` is not called, because calling it
    // is what would seed the tree they never got.
    await prisma.category.createMany({
      data: opts.flat.map((name) => ({ userId: user.id, name, parentId: null })),
    });
  } else {
    await categories.list(user.id, 'fr');
  }
  if (opts.beforeColumn) {
    await prisma.category.updateMany({ where: { userId: user.id }, data: { seedKey: null } });
  }
  const account = await prisma.account.create({
    data: { userId: user.id, name: 'Compte courant', type: 'checking', currency: 'EUR' },
  });
  for (const [i, label] of (opts.labels ?? ['PRLV EDF FACTURE', 'VIR LOYER JANVIER']).entries()) {
    await prisma.transaction.create({
      data: {
        accountId: account.id,
        date: new Date(Date.UTC(2026, 0, 5 + i)),
        amount: '-95.00',
        label,
        searchText: transactionSearchText(label),
        dedupHash: `sk-${n}-${i}`,
      },
    });
  }
  return user.id;
}

/** The top-level categories of a reader, by name, as the screen would list them. */
async function topLevel(userId: string): Promise<string[]> {
  const rows = await prisma.category.findMany({
    where: { userId, parentId: null },
    select: { name: true },
    orderBy: { name: 'asc' },
  });
  return rows.map((r) => r.name);
}

describe.skipIf(!LIVE_DB_URL)('a category renamed on a database the migration just reached', () => {
  it('is filed into, and the catch-up makes no second one', async () => {
    const userId = await reader({ beforeColumn: true });
    const before = await topLevel(userId);
    const home = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: null, name: 'Logement' },
    });
    await categories.patch(userId, home.id, { name: 'Habitation' });

    const run = await transactions.autoCategorize(userId);

    // Both operations filed, under the name the reader gave the category.
    expect(run).toMatchObject({ scanned: 2, categorized: 2 });
    expect(run.byCategory).toEqual({
      'Habitation > Énergie': 1,
      'Habitation > Loyer et charges': 1,
    });
    // And the paysage is the one the reader asked for: `Logement` is gone, `Habitation`
    // is where it was, and nothing was added.
    // Sorted here rather than compared in the database's collation, which orders the
    // accented names differently from JavaScript and has nothing to do with the claim.
    expect((await topLevel(userId)).sort()).toEqual(
      before.map((n) => (n === 'Logement' ? 'Habitation' : n)).sort(),
    );

    // The rename was recognized by what still hangs under it, and the key is now on the
    // row: this costs one pass, on the first run after the migration, and never again.
    const renamed = await prisma.category.findUniqueOrThrow({ where: { id: home.id } });
    expect(renamed.seedKey).toBe('logement');
    const energy = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: home.id, name: 'Énergie' },
    });
    expect(energy.seedKey).toBe('logement/energie');
  });

  it('never gets a second spelling of the name the create route refuses', async () => {
    const userId = await reader({ beforeColumn: true });
    const home = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: null, name: 'Logement' },
    });
    await categories.patch(userId, home.id, { name: 'logement' });

    // The interface refuses `Logement` while `logement` exists...
    await expect(categories.create(userId, 'Logement')).rejects.toThrow();
    await transactions.autoCategorize(userId);
    // ...and so does the catch-up, which reaches the column by another door.
    const spellings = await prisma.category.findMany({
      where: { userId, parentId: null, name: { in: ['Logement', 'logement'] } },
      select: { name: true },
    });
    expect(spellings.map((s) => s.name)).toEqual(['logement']);
  });

  it("gives the key to the reader's category and not to the duplicate beside it", async () => {
    // The account of the probe, in the state `migrate deploy` actually finds it in.
    // The reader renamed `Logement`; the old catch-up then wrote a second `Logement`
    // straight to the database, bypassing the create route, and
    // filed the bills into it. `beforeColumn` leaves every row keyless, so the passes
    // have exactly the evidence a real database offers: one name that matches and one
    // shape that matches, pointing at different rows.
    const userId = await reader({ beforeColumn: true });
    const home = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: null, name: 'Logement' },
    });
    await categories.patch(userId, home.id, { name: 'Habitation' });
    const duplicate = await prisma.category.create({
      data: { userId, name: 'Logement', parentId: null },
    });
    await prisma.category.createMany({
      data: ['Énergie', 'Loyer et charges'].map((name) => ({
        userId,
        name,
        parentId: duplicate.id,
      })),
    });

    const run = await transactions.autoCategorize(userId);

    // The bills arrive in the category the reader kept, not in the one they thought
    // they had made disappear.
    expect(run.byCategory).toEqual({
      'Habitation > Énergie': 1,
      'Habitation > Loyer et charges': 1,
    });
    const kept = await prisma.category.findUniqueOrThrow({ where: { id: home.id } });
    expect(kept.seedKey).toBe('logement');

    // And the duplicate is left exactly as it stands: no key, and its two children
    // still under it with everything they hold. Merging or deleting it would touch the
    // reader's records without being asked; removing it is theirs to do.
    const stale = await prisma.category.findUniqueOrThrow({ where: { id: duplicate.id } });
    expect(stale.seedKey).toBeNull();
    const under = await prisma.category.findMany({
      where: { userId, parentId: duplicate.id },
      select: { name: true, seedKey: true },
    });
    // Sorted here rather than in the database's collation, which orders the accented
    // name differently from JavaScript and has nothing to do with the claim.
    expect(under.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'Énergie', seedKey: null },
      { name: 'Loyer et charges', seedKey: null },
    ]);
  });

  it('leaves a category the reader made themselves without a key', async () => {
    const userId = await reader({ beforeColumn: true });
    const mine = await categories.create(userId, 'Courses de proximité');
    await transactions.autoCategorize(userId);

    // It has no origin in the tree, and handing it one would put it under the ruleset's
    // claim. Several of them can sit there at once, which is what the unique index has to
    // allow: PostgreSQL never compares two NULLs equal.
    const second = await categories.create(userId, 'Cave à vin');
    for (const id of [mine.id, second.id]) {
      const row = await prisma.category.findUniqueOrThrow({ where: { id } });
      expect([row.name, row.seedKey]).toEqual([row.name, null]);
    }
  });

  it('does not flatten the filing of an account seeded with the ten original names', async () => {
    // The other population the migration lands on, and the one the key nearly cost a
    // level of detail. Three of the ten flat names (`Logement`, `Santé`, `Revenus`)
    // are also names in the tree, so the catch-up adopts them. Carrying a key must not
    // read as "the reader deleted `Énergie`": no child ever existed on this account, so
    // the electricity bill goes to `Logement > Énergie` as it did before the column.
    //
    // `Impôts & taxes` is here to hold the other half of the claim: its `&` keeps it
    // from being adopted at all, so it goes down as a new parent, and it has to file
    // exactly as deep as the branches that were adopted. One behaviour, not two.
    const userId = await reader({
      flat: [
        'Alimentation',
        'Logement',
        'Transport',
        'Loisirs',
        'Santé',
        'Abonnements',
        'Revenus',
        'Impôts & taxes',
        'Épargne & investissement',
        'Autre',
      ],
      labels: ['PRLV EDF FACTURE', 'PRLV URSSAF COTISATIONS'],
    });

    const run = await transactions.autoCategorize(userId);

    expect(run).toMatchObject({ scanned: 2, categorized: 2 });
    expect(run.byCategory).toEqual({
      'Logement > Énergie': 1,
      'Impôts et taxes > Cotisations sociales': 1,
    });
    // And the reader's own `Logement` is the row that received the child: no second one
    // was made beside it.
    const homes = await prisma.category.findMany({
      where: { userId, parentId: null, name: 'Logement' },
      select: { id: true, seedKey: true },
    });
    expect(homes.map((h) => h.seedKey)).toEqual(['logement']);
    const energy = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: homes[0]!.id },
      select: { name: true, seedKey: true },
    });
    expect(energy).toEqual({ name: 'Énergie', seedKey: 'logement/energie' });
  });

  it('never writes a third level, even under a category the reader moved', async () => {
    // Reachable with nothing but the operations the product offers. `patch` refuses to
    // move a category that has children, and this one has none, so a keyed `Logement`
    // legitimately ends up on the second level. The catch-up then finds it by key,
    // wherever it now sits, which is the point of the key, and must not hang `Énergie`
    // off it: `create` and `patch` both refuse a third level, and the donut, the budget
    // and the non-expense exclusion all look one parent up and no further, so a category
    // written down there holds money nothing counts.
    const userId = await reader({
      flat: ['Logement', 'Autre'],
      labels: ['PRLV EDF FACTURE'],
    });
    await categories.list(userId, 'fr');
    const home = await prisma.category.findFirstOrThrow({
      where: { userId, seedKey: 'logement' },
    });
    const other = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: null, name: 'Autre' },
    });
    await categories.patch(userId, home.id, { parentId: other.id });

    const run = await transactions.autoCategorize(userId);

    // Filed on the moved category itself, and reported where it actually is.
    expect(run).toMatchObject({ scanned: 1, categorized: 1 });
    expect(run.byCategory).toEqual({ 'Autre > Logement': 1 });

    // And the account is still two levels deep: no row's parent has a parent.
    const all = await prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true, parentId: true },
    });
    const byId = new Map(all.map((c) => [c.id, c]));
    const tooDeep = all.filter((c) => c.parentId && byId.get(c.parentId)!.parentId !== null);
    expect(tooDeep.map((c) => c.name)).toEqual([]);
  });

  it("keeps a renamed non-expense family out of the reader's spending", async () => {
    // The consequence a fake cannot show: `isNonExpense` is what the donut, the budget,
    // the recurring charges, the insights, the recommendations and the profile all read,
    // and it answers off the key. A reader who renamed `Mouvements internes` and lost
    // that key would have seen their own transfers counted as spending, with nothing on
    // screen to say why, and a second `Mouvements internes` appear beside the one they
    // had renamed.
    const userId = await reader({
      beforeColumn: true,
      labels: ['RETRAIT DAB CARREFOUR'],
    });
    const before = await topLevel(userId);
    const moves = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: null, name: 'Mouvements internes' },
    });
    await categories.patch(userId, moves.id, { name: 'Transferts' });

    const run = await transactions.autoCategorize(userId);

    expect(run.byCategory).toEqual({ "Transferts > Retrait d'espèces": 1 });
    // No second family beside the renamed one: the landscape is the reader's, unchanged
    // except for the rename they asked for.
    expect((await topLevel(userId)).sort()).toEqual(
      before.map((n) => (n === 'Mouvements internes' ? 'Transferts' : n)).sort(),
    );

    // And the category the operation landed in is still a move and not spending, which
    // is the whole reason the key had to reach this family.
    const filed = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: moves.id, seedKey: 'mouvements-internes/retrait-d-especes' },
      select: { name: true, seedKey: true },
    });
    expect(filed.name).toBe("Retrait d'espèces");
    const renamed = await prisma.category.findUniqueOrThrow({ where: { id: moves.id } });
    expect(renamed.seedKey).toBe('mouvements-internes');
    expect(isNonExpense(renamed)).toBe(true);
  });

  it('is the only row that can carry its key, and the index is what says so', async () => {
    const userId = await reader();
    const home = await prisma.category.findFirstOrThrow({
      where: { userId, parentId: null, seedKey: 'logement' },
    });
    await categories.patch(userId, home.id, { name: 'Habitation' });

    // The state the defect used to produce, attempted directly against the database.
    await expect(
      prisma.category.create({
        data: { userId, name: 'Logement', parentId: null, seedKey: 'logement' },
      }),
    ).rejects.toThrow();

    // And the constraint is per reader, not global: another account has its own tree.
    const other = await reader();
    const theirs = await prisma.category.findFirstOrThrow({
      where: { userId: other, parentId: null, seedKey: 'logement' },
    });
    expect(theirs.name).toBe('Logement');
  });
});
