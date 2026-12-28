import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { transactionSearchText } from '@badlen/shared';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import { AUTO_CATEGORIZE_MAX_ROWS, TransactionsService } from './transactions.service';
import { suggestMerchantPattern } from './merchant-pattern';

interface TxRow {
  id: string;
  label: string;
  categoryId: string | null;
  // Signed, negative for money out, as the column is. The service reads it now, and
  // reads only its sign: the generic ruleset refuses to file money out under an income
  // category (see matchCategory). Written on every row of every case below rather than
  // defaulted, so no case can rely on a sign it does not say.
  amount: number;
  date?: string;
}
interface CatRow {
  id: string;
  name: string;
  parentId?: string | null;
  /**
   * Left unset by nearly every case below, on purpose: an account seeded before the
   * column existed carries none, and `adoptSeedKeys` is what gives them one. The cases
   * that state a key are the ones about a category the reader has renamed, where the
   * name no longer says anything.
   */
  seedKey?: string | null;
}
interface RuleRow {
  pattern: string;
  categoryId: string;
  id?: string;
  priority?: number;
}

const USER = 'u1';

/** An operation on the reader's current account, as the table holds it. */
const operation = (r: TxRow) => ({
  id: r.id,
  accountId: 'a1',
  label: r.label,
  amount: String(r.amount),
  date: new Date(r.date ?? '2026-01-05T00:00:00.000Z'),
  categoryId: r.categoryId,
  searchText: transactionSearchText(r.label),
  dedupHash: r.id,
});

/** The writes the client sent, to one table or to any. */
const writes = (db: TestDatabase, table?: string) =>
  db
    .statements()
    .filter(
      (s) => /^(INSERT|UPDATE|DELETE)\b/.test(s) && (!table || s.includes(`"public"."${table}"`)),
    );

/** The reads of `table` itself, not of a relation another read brings along. */
const reads = (db: TestDatabase, table: string) =>
  db.statements().filter((s) => s.startsWith(`SELECT "${table}".`));

/**
 * One reader with one current account, the tree and the rules a case states, and its
 * operations, in the database the service reads. `matchCategory` is the real ruleset, so
 * what is proven is both layers together, read back the way a reader would see them.
 *
 * Rules are written in the order listed, a second apart, so at equal priority the first
 * listed is the oldest and wins. A row filed under a category the case does not list
 * (`deja`) gets a bare one of that id: the column is a foreign key, and a name the tree
 * does not know changes nothing for the ruleset.
 */
async function makeService(txRows: TxRow[], seedCats: CatRow[], rules: RuleRow[] = []) {
  const db = await emptyDatabase();
  await db.seed('User', [{ id: USER, email: 'a@example.test', username: 'a', passwordHash: 'x' }]);
  await db.seed('Account', [{ id: 'a1', userId: USER, name: 'Compte courant', type: 'checking' }]);
  const listed = new Set(seedCats.map((c) => c.id));
  const unlisted = [
    ...new Set(
      txRows.flatMap((r) => (r.categoryId && !listed.has(r.categoryId) ? [r.categoryId] : [])),
    ),
  ];
  await db.seed('Category', [
    ...seedCats.map((c) => ({
      id: c.id,
      userId: USER,
      name: c.name,
      parentId: c.parentId ?? null,
      seedKey: c.seedKey ?? null,
    })),
    ...unlisted.map((id) => ({ id, userId: USER, name: id })),
  ]);
  await db.seed(
    'CategoryRule',
    rules.map((r, i) => ({
      id: r.id ?? `rule-${i}`,
      userId: USER,
      pattern: r.pattern,
      categoryId: r.categoryId,
      priority: r.priority ?? 0,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
    })),
  );
  await db.seed('Transaction', txRows.map(operation));

  const seeded = new Set([...listed, ...unlisted]);
  const filedAtStart: Record<string, string | null> = Object.fromEntries(
    txRows.map((r) => [r.id, r.categoryId]),
  );
  /** Each operation's category, as the table holds it now. */
  const filing = async (): Promise<Record<string, string | null>> =>
    Object.fromEntries(
      (
        await db.sql<{ id: string; categoryId: string | null }>(
          'SELECT id, "categoryId" FROM "Transaction"',
        )
      ).map((r) => [r.id, r.categoryId]),
    );
  return {
    db,
    svc: new TransactionsService(db.db),
    filing,
    /** The operations whose category changed since `before`, the seeded one by default. */
    touched: async (before = filedAtStart) =>
      Object.entries(await filing())
        .filter(([id, categoryId]) => categoryId !== (before[id] ?? null))
        .map(([id]) => id),
    /**
     * The categories the service wrote, in the order it wrote them. The table has no
     * timestamp; its physical order is that order, since nothing here deletes a row or
     * rewrites one it created.
     */
    created: async () =>
      (
        await db.sql<{ id: string; name: string; parentId: string | null; seedKey: string | null }>(
          'SELECT id, name, "parentId", "seedKey" FROM "Category" ORDER BY ctid',
        )
      ).filter((c) => !seeded.has(c.id)),
    /** The seed keys the service wrote on the categories the case seeded, in seed order. */
    keyed: async () => {
      const now = new Map(
        (
          await db.sql<{ id: string; seedKey: string | null }>(
            'SELECT id, "seedKey" FROM "Category"',
          )
        ).map((c) => [c.id, c.seedKey]),
      );
      return seedCats
        .filter((c) => now.get(c.id) !== (c.seedKey ?? null))
        .map((c) => [c.id, now.get(c.id)]);
    },
  };
}

/** Another reader, with an uncategorized operation any run of the first one would file. */
async function stranger(db: TestDatabase) {
  await db.seed('User', [{ id: 'u2', email: 'b@example.test', username: 'b', passwordHash: 'x' }]);
  await db.seed('Account', [{ id: 'a2', userId: 'u2', name: 'Compte courant', type: 'checking' }]);
  await db.seed('Transaction', [
    {
      ...operation({ id: 'theirs', label: 'CB FRANPRIX', categoryId: null, amount: -20 }),
      accountId: 'a2',
    },
  ]);
}

describe('TransactionsService.autoCategorize', () => {
  // The tree as the rules now name it: three parents and the children under them.
  const allCats: CatRow[] = [
    { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
    { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
    { id: 'c-out', name: 'Loisirs et sorties', parentId: null },
    { id: 'c-resto', name: 'Restaurants et bars', parentId: 'c-out' },
    { id: 'c-moves', name: 'Mouvements internes', parentId: null },
    { id: 'c-cash', name: "Retrait d'espèces", parentId: 'c-moves' },
  ];

  it('groups by category and totals the operations it filed', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX 1024', categoryId: null, amount: -20 },
      { id: 't2', label: 'CARTE 09/05/23 MONOPRIX', categoryId: null, amount: -20 },
      { id: 't3', label: 'CB UBER *EATS FACT 010121', categoryId: null, amount: -20 },
      { id: 't4', label: 'RETRAIT DAB 01/03/26', categoryId: null, amount: -20 },
      { id: 't5', label: 'CBAEURXGQJATOU', categoryId: null, amount: -20 }, // no match -> ignored
    ];
    const { svc } = await makeService(txRows, allCats);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(5);
    expect(res.byCategory).toEqual({
      'Vie quotidienne > Alimentation': 2,
      'Loisirs et sorties > Restaurants et bars': 1,
      "Mouvements internes > Retrait d'espèces": 1,
    });
    expect(res.categorized).toBe(4);
    // The total matches the sum of the groups.
    const sum = Object.values(res.byCategory).reduce((a, b) => a + b, 0);
    expect(res.categorized).toBe(sum);
  });

  it('without overwrite: reads and updates only the uncategorized operations', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX', categoryId: null, amount: -20 },
      { id: 't2', label: 'CB MONOPRIX', categoryId: 'deja', amount: -20 }, // already categorized -> excluded
    ];
    const { svc, db, touched } = await makeService(txRows, allCats);
    // Another reader's operation, which a run of this one's must neither read nor file.
    await stranger(db);
    const res = await svc.autoCategorize('u1');

    // Only t1 is seen then updated.
    expect(res.scanned).toBe(1);
    expect(await touched()).toEqual(['t1']);
  });

  it('with overwrite: considers every operation, with no categoryId filter', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX', categoryId: null, amount: -20 },
      { id: 't2', label: 'CB MONOPRIX', categoryId: 'deja', amount: -20 },
    ];
    const { svc, db, filing } = await makeService(txRows, allCats);
    // Still the reader's own operations only.
    await stranger(db);
    const res = await svc.autoCategorize('u1', { overwrite: true });

    // Both operations are scanned and recategorized.
    expect(res.scanned).toBe(2);
    expect(res.byCategory).toEqual({ 'Vie quotidienne > Alimentation': 2 });
    expect(res.categorized).toBe(2);
    expect(await filing()).toEqual({ t1: 'c-alim', t2: 'c-alim', theirs: null });
  });

  it('creates the missing category on the fly, and its parent with it', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB FRANPRIX', categoryId: null, amount: -20 }, // the child exists
      { id: 't2', label: 'CB UBER *EATS', categoryId: null, amount: -20 }, // neither level exists
    ];
    // Everyday life and its Alimentation are there; the outings parent is not.
    const { svc, created } = await makeService(txRows, [
      { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
      { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
    ]);
    const res = await svc.autoCategorize('u1');

    // Two rows for one missing leaf: a child cannot be created without its parent.
    const rows = await created();
    expect(rows).toHaveLength(2);
    expect(rows.map((c) => c.name)).toEqual(['Loisirs et sorties', 'Restaurants et bars']);
    expect(rows[1]!.parentId).toBe(rows[0]!.id);
    // The created categories are indeed used for the updates.
    expect(res.byCategory).toEqual({
      'Vie quotidienne > Alimentation': 1,
      'Loisirs et sorties > Restaurants et bars': 1,
    });
    expect(res.categorized).toBe(2);
  });

  it('applies a personal rule BEFORE the generic ruleset', async () => {
    const txRows: TxRow[] = [
      // "MONOPRIX" would match Alimentation generically, but a personal rule wins.
      { id: 't1', label: 'CB MONOPRIX PARIS', categoryId: null, amount: -20 },
      // No personal rule -> falls back to the generic ruleset.
      { id: 't2', label: 'CB FRANPRIX 1024', categoryId: null, amount: -20 },
    ];
    const cats: CatRow[] = [
      { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
      { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
      { id: 'c-perso', name: 'Courses de proximité', parentId: null },
    ];
    const rules: RuleRow[] = [{ pattern: 'monoprix', categoryId: 'c-perso' }];
    const { svc, filing } = await makeService(txRows, cats, rules);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(2);
    expect(res.categorized).toBe(2);
    // t1 assigned by the personal rule (by name of its category), t2 by generic.
    expect(res.byCategory).toEqual({
      'Vie quotidienne > Alimentation': 1,
      'Courses de proximité': 1,
    });
    // The personal rule filed t1 -> c-perso.
    expect(await filing()).toEqual({ t1: 'c-perso', t2: 'c-alim' });
  });

  it('personal rule: matches a substring, blind to case and accents', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'VIR SEPA Chez Léa Café', categoryId: null, amount: -20 },
      { id: 't2', label: 'CB AUTRE COMMERCE', categoryId: null, amount: -20 },
    ];
    const cats: CatRow[] = [{ id: 'c-perso', name: 'Bars', parentId: null }];
    // Accented, lowercase pattern must still match "LEA CAFE" in the normalized label.
    const rules: RuleRow[] = [{ pattern: 'léa café', categoryId: 'c-perso' }];
    const { svc } = await makeService(txRows, cats, rules);
    const res = await svc.autoCategorize('u1');

    expect(res.byCategory).toEqual({ Bars: 1 });
    expect(res.categorized).toBe(1);
  });

  it('respects the priority of the personal rules, highest first', async () => {
    const txRows: TxRow[] = [
      { id: 't1', label: 'CB SUPER SHOP 42', categoryId: null, amount: -20 },
    ];
    const cats: CatRow[] = [
      { id: 'c-a', name: 'Cat A' },
      { id: 'c-b', name: 'Cat B' },
    ];
    // Both match. Written lower priority first, so only the priority can make `super`
    // the first match, which wins.
    const rules: RuleRow[] = [
      { pattern: 'shop', categoryId: 'c-b', priority: 1 },
      { pattern: 'super', categoryId: 'c-a', priority: 2 },
    ];
    const { svc } = await makeService(txRows, cats, rules);
    const res = await svc.autoCategorize('u1');

    expect(res.byCategory).toEqual({ 'Cat A': 1 });
  });

  /**
   * The sign reaches the ruleset, which is the half of the fix a unit test on
   * `matchCategory` cannot show: the amount has to be selected from the row and handed
   * over, and a service that read the label alone would leave every guard in
   * auto-categorize.ts unreachable while its own tests stayed green.
   */
  it('a debit never lands in income, the same label as a credit does', async () => {
    const txRows: TxRow[] = [
      // The café, truncated by the bank into the family-benefit agency.
      { id: 't1', label: 'CB CAF DE PARIS FACT 180521', categoryId: null, amount: -390 },
      // The agency itself.
      { id: 't2', label: 'VIR SEPA CAF DE PARIS', categoryId: null, amount: 290 },
    ];
    const cats: CatRow[] = [
      { id: 'c-rev', name: 'Revenus', parentId: null },
      { id: 'c-allo', name: 'Allocations et aides', parentId: 'c-rev' },
    ];
    const { svc, touched } = await makeService(txRows, cats);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(2);
    expect(res.byCategory).toEqual({ 'Revenus > Allocations et aides': 1 });
    expect(res.categorized).toBe(1);
    // The credit, and only it.
    expect(await touched()).toEqual(['t2']);
  });

  it('resolves no category when nothing matches', async () => {
    const txRows: TxRow[] = [{ id: 't1', label: 'CBAEURXGQJATOU', categoryId: null, amount: -20 }];
    const { svc, db } = await makeService(txRows, allCats);
    const res = await svc.autoCategorize('u1');

    expect(res.scanned).toBe(1);
    expect(res.categorized).toBe(0);
    expect(res.byCategory).toEqual({});
    expect(reads(db, 'Category')).toEqual([]);
    expect(writes(db)).toEqual([]);
  });
});

/**
 * The reader renames a category, and the catch-up leaves it alone.
 *
 * This is the defect the seed key exists for, reproduced here in the shape it was
 * proven in against PostgreSQL: `Logement` renamed to `Habitation`, then a run. Before
 * the key, `resolveCategoryIds` looked the category up by the French label the rule
 * carried, found nothing, made a second `Logement` beside the renamed one and filed the
 * operations into it. The reader asked for a rename and got a duplicate.
 *
 * The live half is in `seed-keys.live.test.ts`, against a real database with the real
 * unique index. What is proven here is the decision, on each shape an account can be in
 * when the run happens.
 */
describe('the category the reader renamed', () => {
  const EDF: TxRow = { id: 't1', label: 'PRLV EDF FACTURE', categoryId: null, amount: -95 };

  it('is filed into, and no second one appears', async () => {
    // The account as it is after the seeding: every category carries its key.
    const { svc, created, filing } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Habitation', parentId: null, seedKey: 'logement' },
        { id: 'c-nrj', name: 'Énergie', parentId: 'c-home', seedKey: 'logement/energie' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(await created()).toEqual([]);
    // Counted under the name the reader gave it, not under the one the rule names.
    expect(res.byCategory).toEqual({ 'Habitation > Énergie': 1 });
    expect((await filing()).t1).toBe('c-nrj');
  });

  it('is recognized by its children when the rename predates the column', async () => {
    // The same account, before `seedKey` existed: nothing carries a key, and the name of
    // the parent no longer matches anything. What is left is the shape underneath.
    const { svc, created, keyed } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Habitation', parentId: null },
        { id: 'c-nrj', name: 'Énergie', parentId: 'c-home' },
        { id: 'c-rent', name: 'Loyer et charges', parentId: 'c-home' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(await created()).toEqual([]);
    expect(res.byCategory).toEqual({ 'Habitation > Énergie': 1 });
    // And the keys are now on the rows, so this costs nothing the next time.
    expect(await keyed()).toEqual([
      ['c-home', 'logement'],
      ['c-nrj', 'logement/energie'],
      ['c-rent', 'logement/loyer-et-charges'],
    ]);
  });

  it('never gets a second spelling of its own name', async () => {
    // The other half of the same defect: the create route refuses `Logement` when
    // `logement` exists, and a catch-up looking up by exact name writes it anyway, where
    // the route compares folded. Both go through the key.
    const { svc, created } = await makeService(
      [EDF],
      [{ id: 'c-home', name: 'logement', parentId: null }],
    );
    const res = await svc.autoCategorize('u1');

    // Nothing at the top level: the row that carries the name is the one filed into.
    expect((await created()).filter((c) => c.parentId === null)).toEqual([]);
    expect(res.byCategory).toEqual({ 'logement > Énergie': 1 });
  });

  it('does not reach a child that was renamed, and says so by writing the tree one', async () => {
    // A child has nothing under it, so nothing can recognize a renamed one without
    // guessing, and `adoptSeedKeys` refuses to guess. What that costs is here rather
    // than hidden: `Électricité et gaz` keeps its name and everything filed under it,
    // and the tree's `Énergie` is written beside it. The parent is where the key does
    // reach, which is why no second `Logement` appears.
    const { svc, created } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Logement', parentId: null },
        { id: 'c-nrj', name: 'Électricité et gaz', parentId: 'c-home' },
        { id: 'c-water', name: 'Eau', parentId: 'c-home' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect((await created()).map((c) => [c.name, c.parentId])).toEqual([['Énergie', 'c-home']]);
    expect(res.byCategory).toEqual({ 'Logement > Énergie': 1 });
  });

  it('files two levels deep on every run, not only the one that opened the branch', async () => {
    // The flat account again, one import later. The first run gives `Logement` its key
    // and puts `Énergie` under it; the second must put `Eau` under it too. Deciding
    // that per parent ("does it already carry a keyed child?") reads the branch this
    // run just opened as a branch the reader has been pruning, and drops February's
    // water bill onto `Logement` while January's electricity went to `Logement >
    // Énergie`. The same import, twice, must file the same way.
    const { svc, db, created } = await makeService(
      [EDF],
      [{ id: 'c-home', name: 'Logement', parentId: null }],
    );

    const january = await svc.autoCategorize('u1');
    expect(january.byCategory).toEqual({ 'Logement > Énergie': 1 });

    // February: the electricity bill is filed now, and the water bill arrives.
    await db.seed('Transaction', [
      operation({ id: 't2', label: 'PRLV VEOLIA EAU', categoryId: null, amount: -40 }),
    ]);
    const february = await svc.autoCategorize('u1');

    expect(february.byCategory).toEqual({ 'Logement > Eau': 1 });
    expect((await created()).map((c) => [c.name, c.parentId])).toEqual([
      ['Énergie', 'c-home'],
      ['Eau', 'c-home'],
    ]);
  });

  it("gives the key to the reader's category and not to the duplicate beside it", async () => {
    // The account the defect was proven on, in the state `migrate deploy` finds it in:
    // the reader renamed `Logement` to `Habitation`, and the old catch-up already put a
    // second `Logement` beside it and filled it. Nothing carries a key yet.
    //
    // The name points at the duplicate and the shape points at the reader's. Shape
    // wins, or the migration would freeze the mistake it exists to repair: the reader's
    // category would stay keyless and empty for ever while the bills kept arriving in
    // the one they thought they had made disappear.
    const { svc, created, filing, keyed } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Habitation', parentId: null },
        { id: 'c-nrj', name: 'Énergie', parentId: 'c-home' },
        { id: 'c-rent', name: 'Loyer et charges', parentId: 'c-home' },
        { id: 'c-water', name: 'Eau', parentId: 'c-home' },
        { id: 'c-dup', name: 'Logement', parentId: null },
        { id: 'c-dup-nrj', name: 'Énergie', parentId: 'c-dup' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(res.byCategory).toEqual({ 'Habitation > Énergie': 1 });
    expect((await filing()).t1).toBe('c-nrj');
    // The reader's branch is the one that got the keys, top and children.
    expect(await keyed()).toEqual([
      ['c-home', 'logement'],
      ['c-nrj', 'logement/energie'],
      ['c-rent', 'logement/loyer-et-charges'],
      ['c-water', 'logement/eau'],
    ]);
    // And the duplicate is left exactly as it stands: no key, nothing merged into it,
    // nothing taken out of it. Removing it is the reader's to do, not this function's.
    expect(await created()).toEqual([]);
  });

  it('files two levels deep on an account seeded with the ten flat names', async () => {
    // The population the migration lands on hardest: ten top-level categories, no
    // children, three of whose names (`Logement`, `Santé`, `Revenus`) are also names in
    // the tree, so `adoptSeedKeys` gives them a key. Carrying a key must change
    // nothing about how deep the operation is filed: the electricity bill belongs under
    // `Logement > Énergie` as it did before the column existed.
    //
    // `Impôts & taxes` is the check that this is one behaviour and not two: its
    // spelling keeps it from being adopted, so it goes down as a fresh parent, and it
    // must file exactly as deep as the branches that were adopted.
    const { svc, created } = await makeService(
      [EDF, { id: 't2', label: 'PRLV URSSAF', categoryId: null, amount: -300 }],
      [
        { id: 'c-food', name: 'Alimentation', parentId: null },
        { id: 'c-home', name: 'Logement', parentId: null },
        { id: 'c-tax', name: 'Impôts & taxes', parentId: null },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(res.byCategory).toEqual({
      'Logement > Énergie': 1,
      'Impôts et taxes > Cotisations sociales': 1,
    });
    // The reader's flat `Logement` is the one filed under, not a second one beside it.
    // Written in the list's order, newest operation first, so the URSSAF branch comes first.
    const rows = await created();
    expect(rows.map((c) => [c.name, c.parentId])).toEqual([
      ['Impôts et taxes', null],
      ['Cotisations sociales', rows[0]!.id],
      ['Énergie', 'c-home'],
    ]);
  });

  it('writes no second root under a name a sibling holds, and files nowhere instead', async () => {
    // Rare, and judged on what it costs rather than on how often it happens: the reader
    // deleted the `Vie quotidienne` branch, then renamed `Mouvements internes` into the
    // name it freed. Both gestures are offered, and the create route allows the second
    // since no root carries that name any more.
    //
    // Two things must not happen here. A second `Vie quotidienne` must not be written
    // beside the first, which is what the create route refuses and what the index cannot
    // refuse at the top level, since PostgreSQL never compares two NULL parents equal.
    // And the groceries must not be filed into the row that holds the name, because it
    // answers for another family: `isNonExpense` calls that family a move, so they would
    // leave the donut, the budget, the recurring charges, the insights, the
    // recommendations and the profile with nothing on screen to say why, and
    // `Alimentation` would end up under it carrying a third family's key for good.
    //
    // So nothing is written and the target is not resolved. The operation stays
    // uncategorized, which the reader sees and repairs in one gesture: visible
    // incompleteness over apparent correctness.
    const { svc, created } = await makeService(
      [{ id: 't1', label: 'CARREFOUR MARKET', categoryId: null, amount: -54 }],
      [{ id: 'c-moves', name: 'Vie quotidienne', parentId: null, seedKey: 'mouvements-internes' }],
    );
    const res = await svc.autoCategorize('u1');

    expect(await created()).toEqual([]);
    expect(res).toMatchObject({ scanned: 1, categorized: 0, byCategory: {} });
  });

  it('writes nothing into a child that holds the name but answers for another family', async () => {
    // The same rule, one storey down. The reader deleted `Logement > Eau`, moved
    // `Mouvements internes > Chèque` under `Logement`, which `patch` allows because the
    // child carries nothing, and renamed it `Eau`, which no sibling holds any more.
    //
    // The water bills must not land there. That row answers for a non-expense family,
    // so they would leave the insights, the recommendations and the profile while still
    // counting in the donut and the budget, which read the parent: the same euro spent
    // on one screen and moved on the other. Nothing is resolved, the bills stay
    // uncategorized, and the reader sees them.
    const { svc, created } = await makeService(
      [{ id: 't1', label: 'VEOLIA EAU', categoryId: null, amount: -38 }],
      [
        { id: 'c-home', name: 'Logement', parentId: null, seedKey: 'logement' },
        {
          id: 'c-cheque',
          name: 'Eau',
          parentId: 'c-home',
          seedKey: 'mouvements-internes/cheque',
        },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(await created()).toEqual([]);
    expect(res).toMatchObject({ scanned: 1, categorized: 0, byCategory: {} });
  });

  it('files into a sibling of the same branch that took the name of a deleted child', async () => {
    // The other side of the guard above, and the case it must not catch. The reader
    // deleted `Logement > Énergie`, then renamed `Logement > Eau` to `Énergie`. Both are
    // gestures the product offers, and the second is exactly the rename the seed keys
    // exist to respect. The row keeps `logement/eau`.
    //
    // Nothing here is at risk: the row hangs under `Logement`, so the donut, the budget
    // and the database filter all answer `logement` for it, and no family's key ends up
    // under another family's parent. Refusing it would only leave the EDF bills
    // uncategorized on every import, for ever.
    const { svc, created } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Logement', parentId: null, seedKey: 'logement' },
        { id: 'c-eau', name: 'Énergie', parentId: 'c-home', seedKey: 'logement/eau' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(await created()).toEqual([]);
    expect(res).toMatchObject({
      scanned: 1,
      categorized: 1,
      byCategory: { 'Logement > Énergie': 1 },
    });
  });

  it('does not hand a branch over for one child that happens to share a name', async () => {
    // The reader made a `Banque` of their own and a `Chèque` under it. The tree hands
    // out a `Chèque` too, under `Mouvements internes`. One name in common is a
    // coincidence and not evidence: adopting on it would put every euro the reader filed
    // there under the ruleset's claim on the strength of a single word, and under this
    // branch it would take them out of the spending figures on top, since a non-expense
    // family is money moved and not money spent. That floor is the whole guard, and it
    // is the same one for every family.
    const { svc, keyed } = await makeService(
      [EDF],
      [
        { id: 'c-bank', name: 'Banque', parentId: null },
        { id: 'c-cheque', name: 'Chèque', parentId: 'c-bank' },
      ],
    );
    await svc.autoCategorize('u1');

    expect(await keyed()).toEqual([]);
  });

  it('keeps an exact name against a single child of the same branch', async () => {
    // The flat account: the reader's `Logement` carries years of operations and, by
    // construction, no child at all, and beside it they made a `Maison` holding one
    // `Eau`. Zero against one is not shape beating a name: it is one incidental child
    // taking a whole branch and every bill after it, since the resolver looks the key up
    // and would find `Maison` for ever.
    const { svc, created, keyed } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Logement', parentId: null },
        { id: 'c-house', name: 'Maison', parentId: null },
        { id: 'c-water', name: 'Eau', parentId: 'c-house' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(await keyed()).toEqual([['c-home', 'logement']]);
    expect(res.byCategory).toEqual({ 'Logement > Énergie': 1 });
    expect((await created()).map((c) => [c.name, c.parentId])).toEqual([['Énergie', 'c-home']]);
  });

  it('is not outweighed by one branch name a rival holds twice', async () => {
    // Both spellings of one name can sit under one parent: the create route folds case,
    // but the old catch-up wrote straight to the database and
    // `@@unique([userId, name, parentId])` reads `Eau` and `eau` as two different names.
    // That is the residue this whole change is about, one level down.
    //
    // So `Maison` holds three rows but only two of the branch's names, exactly as much
    // as the `Habitation` the reader actually renamed. Counting rows instead of names
    // would make the coincidence outweigh the real thing, and every housing bill after
    // it would land in `Maison` while the reader's own branch stayed keyless for ever.
    const { svc, filing, keyed } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Habitation', parentId: null },
        { id: 'c-rent', name: 'Loyer et charges', parentId: 'c-home' },
        { id: 'c-nrj', name: 'Énergie', parentId: 'c-home' },
        { id: 'c-mine', name: 'Maison', parentId: null },
        { id: 'c-water', name: 'Eau', parentId: 'c-mine' },
        { id: 'c-water2', name: 'eau', parentId: 'c-mine' },
        { id: 'c-mine-nrj', name: 'Énergie', parentId: 'c-mine' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(res.byCategory).toEqual({ 'Habitation > Énergie': 1 });
    expect((await filing()).t1).toBe('c-nrj');
    // The key went to the reader's branch, and nothing of theirs under `Maison` was
    // claimed by the tree.
    expect(await keyed()).toEqual([
      ['c-home', 'logement'],
      ['c-rent', 'logement/loyer-et-charges'],
      ['c-nrj', 'logement/energie'],
    ]);
  });

  it('recognizes a renamed non-expense family instead of building a second one', async () => {
    // `Mouvements internes` is one of the two families the whole product treats as money
    // moved and not money spent, and this pass once refused to recognize either of them
    // from a shape. What that produced is here: the reader who had renamed it kept a
    // filled `Transferts` with no key, the resolver found no row for the key and made a
    // fresh `Mouvements internes` beside it, which is the duplicate the seed key exists
    // to prevent, and from then on the new one was outside the spending figures while
    // everything they had actually filed counted as spending again.
    const { svc, created, filing, keyed } = await makeService(
      [{ id: 't1', label: 'RETRAIT DAB CARREFOUR', categoryId: null, amount: -60 }],
      [
        { id: 'c-tr', name: 'Transferts', parentId: null },
        { id: 'c-vir', name: 'Virement entre mes comptes', parentId: 'c-tr' },
        { id: 'c-cash', name: "Retrait d'espèces", parentId: 'c-tr' },
        { id: 'c-cheque', name: 'Chèque', parentId: 'c-tr' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(await created()).toEqual([]);
    expect(res.byCategory).toEqual({ "Transferts > Retrait d'espèces": 1 });
    expect((await filing()).t1).toBe('c-cash');
    // The key is on the reader's row, which is what keeps `isNonExpense` answering true
    // for it and for everything under it.
    expect(await keyed()).toEqual([
      ['c-tr', 'mouvements-internes'],
      ['c-vir', 'mouvements-internes/virement-entre-mes-comptes'],
      ['c-cash', 'mouvements-internes/retrait-d-especes'],
      ['c-cheque', 'mouvements-internes/cheque'],
    ]);
  });

  it('files on the category itself when the reader moved it under another one', async () => {
    // `patch` lets a top-level category move under another as long as it carries no
    // children, so a keyed `Logement` can end up on the second level. Writing `Énergie`
    // under it there would make a third, a depth `create` and `patch` both refuse and
    // that nothing downstream reads: the donut, the budget and the non-expense exclusion
    // all look one parent up and no further, so those euros would quietly stop being
    // counted. Two levels, never three.
    const { svc, created } = await makeService(
      [EDF],
      [
        { id: 'c-other', name: 'Autre', parentId: null },
        { id: 'c-home', name: 'Logement', parentId: 'c-other', seedKey: 'logement' },
      ],
    );
    const res = await svc.autoCategorize('u1');

    expect(await created()).toEqual([]);
    expect(res.byCategory).toEqual({ 'Autre > Logement': 1 });
  });

  it('leaves a category the reader made themselves without a key', async () => {
    // It has no origin in the tree, and handing it one would put it under the ruleset's
    // claim: the next run would file somebody else's electricity into it.
    const { svc, keyed } = await makeService(
      [EDF],
      [
        { id: 'c-home', name: 'Logement', parentId: null },
        { id: 'c-mine', name: 'Piscine', parentId: 'c-home' },
        { id: 'c-own', name: 'Courses de proximité', parentId: null },
      ],
    );
    await svc.autoCategorize('u1');

    expect((await keyed()).map(([id]) => id)).toEqual(['c-home']);
  });
});

/**
 * The tree the tests below file into, and the merchant they file.
 *
 * `RELAY` is the case this is written on: two shapes of label for one newsagent, and
 * three more of its lines sitting uncategorized behind the one being filed.
 */
const OFFER_CATS: CatRow[] = [
  { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
  { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
  { id: 'c-out', name: 'Loisirs et sorties', parentId: null },
  { id: 'c-resto', name: 'Restaurants et bars', parentId: 'c-out' },
];

describe('TransactionsService.ruleSuggestion', () => {
  const rows: TxRow[] = [
    // The one being filed, still uncategorized in the database: the reader has picked a
    // category in the form and not pressed Save.
    { id: 't1', label: 'CARTE 05/09/25 RELAY 4 CB*0000', categoryId: null, amount: -3.2 },
    { id: 't2', label: 'CB 481203SC RELAY FACT 280419', categoryId: null, amount: -2.1 },
    { id: 't3', label: 'CARTE 11/10/25 RELAY 7 CB*0000', categoryId: null, amount: -4.9 },
    { id: 't4', label: 'CB RELAY FACT 090525', categoryId: null, amount: -1.8 },
    // Already filed, by the reader or by a rule. It is not the offer's to count and not
    // the offer's to touch.
    { id: 't5', label: 'CARTE 02/02/25 RELAY 4 CB*0000', categoryId: 'c-alim', amount: -2.4 },
    { id: 't6', label: 'CB MONOPRIX FACT 010225', categoryId: null, amount: -42 },
  ];

  it("offers the label's merchant and counts the other uncategorized rows", async () => {
    const { svc } = await makeService(rows, OFFER_CATS);
    const res = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      excludeId: 't1',
    });

    expect(res.pattern).toBe('RELAY');
    // t2, t3 and t4. Not t1, which is the row on screen, and not t5, which is filed.
    expect(res.otherUncategorized).toBe(3);
    expect(res.existingRule).toBeNull();
  });

  it('does not count the operation being filed', async () => {
    const { svc } = await makeService(rows, OFFER_CATS);
    const withExclusion = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      excludeId: 't1',
    });
    const without = await svc.ruleSuggestion('u1', { label: 'CARTE 05/09/25 RELAY 4 CB*0000' });
    expect(without.otherUncategorized).toBe(withExclusion.otherUncategorized + 1);
  });

  it('follows the pattern the reader corrected', async () => {
    const { svc } = await makeService(rows, OFFER_CATS);
    // Narrowed by hand to the second shape only: one row, not three.
    const res = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      pattern: 'RELAY FACT 090525',
      excludeId: 't1',
    });
    expect(res.pattern).toBe('RELAY FACT 090525');
    expect(res.otherUncategorized).toBe(1);
  });

  it('names the rule that already carries the pattern, offering no second one', async () => {
    const { svc } = await makeService(rows, OFFER_CATS, [
      { pattern: 'relay', categoryId: 'c-resto' },
    ]);
    const res = await svc.ruleSuggestion('u1', {
      label: 'CARTE 05/09/25 RELAY 4 CB*0000',
      excludeId: 't1',
    });
    // Folded before comparison, so `relay` and `RELAY` are the one rule the matcher
    // sees them as.
    expect(res.existingRule).toMatchObject({
      pattern: 'relay',
      categoryName: 'Restaurants et bars',
      parentName: 'Loisirs et sorties',
    });
  });

  it('offers nothing when the label carries no merchant', async () => {
    const { svc } = await makeService(rows, OFFER_CATS);
    const res = await svc.ruleSuggestion('u1', { label: 'CARTE 05/09/25 CB*0000' });
    expect(res).toEqual({ pattern: null, otherUncategorized: 0, existingRule: null });
  });
});

describe('TransactionsService.autoCategorize, narrowed to one pattern', () => {
  const rows: TxRow[] = [
    { id: 't2', label: 'CB 481203SC RELAY FACT 280419', categoryId: null, amount: -2.1 },
    { id: 't3', label: 'CARTE 11/10/25 RELAY 7 CB*0000', categoryId: null, amount: -4.9 },
    { id: 't4', label: 'CB RELAY FACT 090525', categoryId: null, amount: -1.8 },
    { id: 't5', label: 'CARTE 02/02/25 RELAY 4 CB*0000', categoryId: 'c-alim', amount: -2.4 },
    // Uncategorized and matched by the GENERIC ruleset, which is exactly what must not
    // be swept along: the reader asked about one merchant.
    { id: 't6', label: 'CB MONOPRIX FACT 010225', categoryId: null, amount: -42 },
  ];

  it('files only the operations the requested pattern matches', async () => {
    const { svc, touched } = await makeService(rows, OFFER_CATS, [
      { pattern: 'RELAY', categoryId: 'c-resto' },
    ]);
    const res = await svc.autoCategorize('u1', { pattern: 'RELAY' });

    expect(res.scanned).toBe(3);
    expect(res.categorized).toBe(3);
    expect(res.byCategory).toEqual({ 'Loisirs et sorties > Restaurants et bars': 3 });
    expect((await touched()).sort()).toEqual(['t2', 't3', 't4']);
  });

  /**
   * The line this feature is not allowed to cross.
   *
   * A row that already carries a category was filed by the reader or by a rule they
   * wrote, and re-filing it from an offer about a different row is how a categorization
   * feature stops being believed. Held here on the narrowed run and on the whole-account
   * one alike, and by naming the row rather than by reading the `where` clause: the
   * narrowing happens in the application, so a `where` that looked right would prove
   * nothing about what the filter went on to do.
   */
  it('never touches an operation that already carries a category', async () => {
    for (const opts of [{ pattern: 'RELAY' }, {}, { pattern: 'relay' }]) {
      const { svc, touched } = await makeService(rows, OFFER_CATS, [
        { pattern: 'RELAY', categoryId: 'c-resto' },
      ]);
      await svc.autoCategorize('u1', opts);
      expect(await touched()).not.toContain('t5');
    }
  });

  it("folds the pattern's accents and case as the matcher does", async () => {
    const accented: TxRow[] = [
      { id: 'a1', label: 'CB Chez Léa Café FACT 010121', categoryId: null, amount: -12 },
    ];
    const { svc } = await makeService(accented, OFFER_CATS, [
      { pattern: 'CHEZ LEA CAFE', categoryId: 'c-resto' },
    ]);
    const res = await svc.autoCategorize('u1', { pattern: 'chez lea cafe' });
    expect(res.categorized).toBe(1);
  });

  it('a pattern matching nothing files nothing', async () => {
    const { svc, db } = await makeService(rows, OFFER_CATS, [
      { pattern: 'RELAY', categoryId: 'c-resto' },
    ]);
    const res = await svc.autoCategorize('u1', { pattern: 'MANUCURIST' });
    expect(res).toMatchObject({ scanned: 0, categorized: 0, byCategory: {} });
    expect(writes(db, 'Transaction')).toEqual([]);
  });
});

/**
 * What the reader is actually promised: file a merchant once and the next statement
 * files itself.
 *
 * The rule created from the offer is an ordinary CategoryRule row, so the operation that
 * arrives next month is filed by the run the Categories page has always offered, with no
 * second mechanism anywhere. This test is the whole claim in one place: derive the
 * pattern from the label the reader filed, store it as `createRule` would, then let a
 * label the reader has never seen arrive and be filed.
 */
describe('the merchant filed once, on the next import', () => {
  it('files a new operation of the same merchant without asking', async () => {
    const filedByHand = 'CARTE 05/09/25 RELAY 4 CB*0000';
    const pattern = suggestMerchantPattern(filedByHand);
    expect(pattern).toBe('RELAY');

    // The statement that lands next month: a shape of label the account has never
    // carried, uncategorized as every imported row is.
    const imported: TxRow[] = [
      { id: 'new1', label: 'CB 998877XY RELAY FACT 010226', categoryId: null, amount: -3.6 },
      { id: 'new2', label: 'CARTE 03/02/26 RELAY 4 CB*0000', categoryId: null, amount: -2.9 },
      { id: 'new3', label: 'CB LA BINOUZE FACT 020226', categoryId: null, amount: -18 },
    ];
    const { svc, touched } = await makeService(imported, OFFER_CATS, [
      { pattern: pattern!, categoryId: 'c-resto' },
    ]);

    // The ordinary whole-account run, the one the Categories page button posts.
    const res = await svc.autoCategorize('u1');
    expect(res.byCategory['Loisirs et sorties > Restaurants et bars']).toBe(2);
    expect((await touched()).sort()).toEqual(['new1', 'new2']);
  });
});

/**
 * The pass the operations page asks for: proposed first, written only once the reader has
 * kept, dropped or corrected each line.
 */
describe('TransactionsService.previewAutoCategorize and applyAutoCategorize', () => {
  const cats: CatRow[] = [
    { id: 'c-daily', name: 'Vie quotidienne', parentId: null },
    { id: 'c-alim', name: 'Alimentation', parentId: 'c-daily' },
    { id: 'c-out', name: 'Loisirs et sorties', parentId: null },
    { id: 'c-resto', name: 'Restaurants et bars', parentId: 'c-out' },
  ];
  const rows = (): TxRow[] => [
    { id: 't1', label: 'CB FRANPRIX 1024', categoryId: null, amount: -20 },
    { id: 't2', label: 'CB RELAY FACT 090525', categoryId: null, amount: -2 },
    { id: 't3', label: 'RETRAIT DAB 01/03/26', categoryId: null, amount: -50 },
    { id: 't4', label: 'CBAEURXGQJATOU', categoryId: null, amount: -9 },
  ];
  const rule = [{ pattern: 'RELAY', categoryId: 'c-resto' }];

  it('proposes without writing anything, a category the tree lacks included', async () => {
    const { svc, db } = await makeService(rows(), cats, rule);
    const proposals = await svc.previewAutoCategorize('u1');

    expect(writes(db)).toEqual([]);
    const byId = Object.fromEntries(proposals.map((p) => [p.id, p]));
    expect(Object.keys(byId).sort()).toEqual(['t1', 't2', 't3']);
    expect(byId.t1).toMatchObject({
      categoryId: 'c-alim',
      categoryName: 'Vie quotidienne > Alimentation',
      matchedBy: 'keyword',
      match: 'FRANPRIX',
      accountName: 'Compte courant',
      amount: '-20',
      date: '2026-01-05',
    });
    expect(byId.t2).toMatchObject({ categoryId: 'c-resto', matchedBy: 'rule', match: 'RELAY' });
    // No "Mouvements internes" in this tree: named, and created only if it is kept.
    expect(byId.t3).toMatchObject({
      categoryId: null,
      categoryName: "Mouvements internes > Retrait d'espèces",
    });
  });

  // Security audit of 26 December 2026, low finding: the pass read every operation of the
  // reader, however many, and matched them on the event loop.
  it('reads no more operations than one pass is allowed, the newest first', async () => {
    const many: TxRow[] = Array.from({ length: AUTO_CATEGORIZE_MAX_ROWS + 5 }, (_, i) => ({
      id: `m${i}`,
      label: 'CB FRANPRIX 1024',
      categoryId: null,
      amount: -20,
      date: new Date(Date.UTC(2020, 0, 1) + i * 60_000).toISOString(),
    }));
    const { svc } = await makeService(many, cats, rule);
    const proposals = await svc.previewAutoCategorize('u1');
    expect(proposals).toHaveLength(AUTO_CATEGORIZE_MAX_ROWS);
    expect(proposals.some((p) => p.id === `m${AUTO_CATEGORIZE_MAX_ROWS + 4}`)).toBe(true);
    expect(proposals.some((p) => p.id === 'm0')).toBe(false);
  }, 60_000);

  it('writes only the kept proposals, creating a missing category only then', async () => {
    const { svc, db, touched, created } = await makeService(rows(), cats, rule);
    const proposals = await svc.previewAutoCategorize('u1');
    const kept = proposals.filter((p) => p.id !== 't1').map(({ id, stamp }) => ({ id, stamp }));

    const res = await svc.applyAutoCategorize('u1', kept);

    expect(res).toEqual({ categorized: 2, stale: 0 });
    expect((await touched()).sort()).toEqual(['t2', 't3']);
    // Each write is held to the uncategorized rows again, so a row filed between the
    // check and the write keeps its category: no state of a sequential test can show it.
    const filed = writes(db, 'Transaction');
    expect(filed.length).toBeGreaterThan(0);
    expect(filed.every((w) => w.includes('"Transaction"."categoryId" IS NULL'))).toBe(true);
    expect(await created()).toHaveLength(2);
  });

  it('files a corrected line under the category the reader picked, if it is theirs', async () => {
    const { svc, db, touched, filing } = await makeService(rows(), cats, rule);
    const proposals = await svc.previewAutoCategorize('u1');
    const t1 = proposals.find((p) => p.id === 't1');
    const t2 = proposals.find((p) => p.id === 't2');

    const res = await svc.applyAutoCategorize('u1', [
      { id: t1!.id, stamp: t1!.stamp, categoryId: 'c-out' },
      { id: t2!.id, stamp: t2!.stamp, categoryId: 'someone-elses' },
    ]);

    expect(res).toEqual({ categorized: 1, stale: 1 });
    expect(writes(db, 'Transaction')).toHaveLength(1);
    expect(await touched()).toEqual(['t1']);
    expect((await filing()).t1).toBe('c-out');
  });

  it('leaves an operation edited or categorized since the preview', async () => {
    const { svc, db, touched, filing } = await makeService(rows(), cats, rule);
    const proposals = await svc.previewAutoCategorize('u1');
    await db.sql(
      `UPDATE "Transaction" SET label = 'CB FRANPRIX 1024 REMBOURSEMENT' WHERE id = 't1'`,
    );
    await db.sql(`UPDATE "Transaction" SET "categoryId" = 'c-daily' WHERE id = 't2'`);
    const before = await filing();

    const res = await svc.applyAutoCategorize(
      'u1',
      proposals.map(({ id, stamp }) => ({ id, stamp })),
    );

    expect(res).toEqual({ categorized: 1, stale: 2 });
    expect(await touched(before)).toEqual(['t3']);
  });
});

/**
 * A rule written after some operations were filed leaves them where they are. The refile
 * pass offers to move the ones the rule matches, from the same preview.
 */
describe('TransactionsService refiling what a new rule matches', () => {
  const cats: CatRow[] = [
    { id: 'c-alim', name: 'Alimentation', parentId: null },
    { id: 'c-resto', name: 'Restaurants et bars', parentId: null },
    { id: 'c-loisirs', name: 'Loisirs', parentId: null },
  ];
  const rows = (): TxRow[] => [
    // Filed by hand as groceries, and the rule says restaurant.
    { id: 'filed', label: 'CB RELAY FACT 090525', categoryId: 'c-alim', amount: -2 },
    { id: 'blank', label: 'CB RELAY GARE LYON', categoryId: null, amount: -4 },
    { id: 'already', label: 'RELAY PRESSE', categoryId: 'c-resto', amount: -3 },
    { id: 'other', label: 'CB FRANPRIX 1024', categoryId: 'c-alim', amount: -20 },
  ];
  const rules = [{ id: 'r1', pattern: 'RELAY', categoryId: 'c-resto' }];

  it('offers only the matched operations filed under another category, and writes nothing', async () => {
    const { svc, db } = await makeService(rows(), cats, rules);
    const proposals = await svc.previewAutoCategorize('u1', undefined, 'r1');

    expect(writes(db)).toEqual([]);
    expect(proposals.map((p) => p.id)).toEqual(['filed']);
    expect(proposals[0]).toMatchObject({
      categoryId: 'c-resto',
      categoryName: 'Restaurants et bars',
      fromCategoryName: 'Alimentation',
      matchedBy: 'rule',
    });
  });

  it('refuses a rule that is not the reader’s', async () => {
    const { svc } = await makeService(rows(), cats, rules);
    await expect(svc.previewAutoCategorize('u1', undefined, 'nope')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('moves the kept operations, and the uncategorized ones stay out of a refile', async () => {
    const { svc, filing } = await makeService(rows(), cats, rules);
    const [filed] = await svc.previewAutoCategorize('u1', undefined, 'r1');
    // What a refile preview would stamp a row of that label, amount, day and account with.
    const blankStamp = createHash('sha256')
      .update(JSON.stringify(['CB RELAY GARE LYON', '-4', '2026-01-05T00:00:00.000Z', 'a1', null]))
      .digest('base64url');

    const res = await svc.applyAutoCategorize(
      'u1',
      [
        { id: filed!.id, stamp: filed!.stamp, categoryId: 'c-resto' },
        // Never part of the preview, but carrying the stamp a preview gives it.
        { id: 'blank', stamp: blankStamp, categoryId: 'c-resto' },
      ],
      undefined,
      true,
    );

    expect(res).toEqual({ categorized: 1, stale: 1 });
    expect(await filing()).toMatchObject({ filed: 'c-resto', blank: null, other: 'c-alim' });
  });

  it('leaves an operation the reader refiled since the preview', async () => {
    const { svc, db, filing } = await makeService(rows(), cats, rules);
    const [filed] = await svc.previewAutoCategorize('u1', undefined, 'r1');
    await db.sql(`UPDATE "Transaction" SET "categoryId" = 'c-loisirs' WHERE id = 'filed'`);

    const res = await svc.applyAutoCategorize(
      'u1',
      [{ id: filed!.id, stamp: filed!.stamp, categoryId: 'c-resto' }],
      undefined,
      true,
    );

    expect(res).toEqual({ categorized: 0, stale: 1 });
    expect((await filing()).filed).toBe('c-loisirs');
  });
});
