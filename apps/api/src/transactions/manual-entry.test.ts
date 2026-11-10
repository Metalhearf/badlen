import { describe, it, expect } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ImportService } from '../import/import.service';
import { TransactionsService } from './transactions.service';
import { PatchTransactionDto } from './dto';

/**
 * Entering, editing and deleting an operation by hand, and what each of those three
 * gestures does to an import that comes after it.
 *
 * The two services share one in-memory store rather than being mocked apart, because
 * everything under test here is an interaction between them: the fingerprint an edit does
 * not move is the one the next import looks for, and the gravestone a deletion leaves is
 * read only by the import path. Fakes that assert on calls would let both sides drift
 * while every expectation still passed.
 *
 * The store reproduces the two constraints the real schema carries, since they are the
 * subject: the unique index `(accountId, dedupHash)` on Transaction, which `createMany`
 * honours the way `skipDuplicates` does, and the same unique pair on DeletedTransaction,
 * which the upsert lands on.
 */

interface TxRow {
  id: string;
  accountId: string;
  date: Date;
  amount: string;
  currency: string;
  label: string;
  type: string | null;
  fee: string | null;
  tax: string | null;
  categoryId: string | null;
  source: string | null;
  dedupHash: string;
  createdAt: Date;
}

interface TombRow {
  id: string;
  accountId: string;
  dedupHash: string;
  deletedAt: Date;
}

const ACCOUNTS = [
  { id: 'acc-1', userId: 'u1', name: 'Compte courant', currency: 'EUR' },
  { id: 'acc-2', userId: 'u2', name: "Compte d'un autre", currency: 'EUR' },
];
const CATEGORIES = [
  { id: 'cat-1', userId: 'u1', name: 'Alimentation' },
  { id: 'cat-2', userId: 'u2', name: "Categorie d'un autre" },
];

function pick<T extends object>(row: T, select?: Record<string, boolean>): unknown {
  if (!select) return row;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(select)) out[k] = (row as Record<string, unknown>)[k];
  return out;
}

function makeStore() {
  const txs: TxRow[] = [];
  const tombs: TombRow[] = [];
  let seq = 0;

  const join = (r: TxRow) => ({
    ...r,
    category: CATEGORIES.find((c) => c.id === r.categoryId) ?? null,
    account: ACCOUNTS.find((a) => a.id === r.accountId)!,
  });

  /** `where: { id, account: { userId } }`, the ownership check every route makes. */
  const owned = (where: { id: string; account?: { userId: string } }) =>
    txs.find(
      (r) =>
        r.id === where.id &&
        (!where.account ||
          ACCOUNTS.find((a) => a.id === r.accountId)?.userId === where.account.userId),
    ) ?? null;

  const prisma = {
    account: {
      findFirst: ({ where }: { where: { id: string; userId: string } }) =>
        Promise.resolve(
          ACCOUNTS.find((a) => a.id === where.id && a.userId === where.userId) ?? null,
        ),
    },
    category: {
      findFirst: ({ where }: { where: { id: string; userId: string } }) =>
        Promise.resolve(
          CATEGORIES.find((c) => c.id === where.id && c.userId === where.userId) ?? null,
        ),
    },
    transaction: {
      create: ({ data }: { data: Omit<TxRow, 'id' | 'createdAt'> }) => {
        const row: TxRow = { ...data, id: `tx-${++seq}`, createdAt: new Date(2026, 0, seq) };
        txs.push(row);
        return Promise.resolve(join(row));
      },
      // skipDuplicates on the (accountId, dedupHash) unique index.
      createMany: ({ data }: { data: Omit<TxRow, 'id' | 'createdAt'>[] }) => {
        for (const d of data) {
          if (txs.some((r) => r.accountId === d.accountId && r.dedupHash === d.dedupHash)) continue;
          txs.push({ ...d, id: `tx-${++seq}`, createdAt: new Date(2026, 0, seq) });
        }
        return Promise.resolve({ count: 0 });
      },
      findFirst: ({
        where,
        select,
        orderBy,
      }: {
        where: { id?: string; accountId?: string; account?: { userId: string } };
        select?: Record<string, boolean>;
        orderBy?: unknown;
      }) => {
        if (where.id) {
          const row = owned(where as { id: string; account?: { userId: string } });
          return Promise.resolve(row ? pick(join(row), select) : null);
        }
        // The `latest date on the account` lookup reconcile makes.
        void orderBy;
        const mine = txs
          .filter((r) => r.accountId === where.accountId)
          .sort((a, b) => b.date.getTime() - a.date.getTime());
        return Promise.resolve(mine[0] ? pick(mine[0], select) : null);
      },
      findMany: ({
        where,
        select,
        include,
      }: {
        where: {
          accountId?: string;
          account?: { userId: string };
          dedupHash?: { in: string[] };
          date?: { gte: Date; lte: Date };
        };
        select?: Record<string, boolean>;
        include?: unknown;
      }) => {
        let out = txs.filter((r) => {
          if (where.accountId && r.accountId !== where.accountId) return false;
          if (
            where.account &&
            ACCOUNTS.find((a) => a.id === r.accountId)?.userId !== where.account.userId
          )
            return false;
          if (where.dedupHash && !where.dedupHash.in.includes(r.dedupHash)) return false;
          if (where.date && (r.date < where.date.gte || r.date > where.date.lte)) return false;
          return true;
        });
        out = [...out].sort((a, b) => b.date.getTime() - a.date.getTime());
        if (include) return Promise.resolve(out.map(join));
        return Promise.resolve(out.map((r) => pick(r, select)));
      },
      count: ({ where }: { where: { accountId: string } }) =>
        Promise.resolve(txs.filter((r) => r.accountId === where.accountId).length),
      update: ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown> & {
          category?: { connect?: { id: string }; disconnect?: boolean };
        };
      }) => {
        const row = txs.find((r) => r.id === where.id)!;
        for (const [k, v] of Object.entries(data)) {
          if (k === 'category') continue;
          (row as unknown as Record<string, unknown>)[k] = v;
        }
        if (data.category) {
          row.categoryId = data.category.connect ? data.category.connect.id : null;
        }
        return Promise.resolve(join(row));
      },
      delete: ({ where }: { where: { id: string } }) => {
        const i = txs.findIndex((r) => r.id === where.id);
        const [row] = txs.splice(i, 1);
        return Promise.resolve(row!);
      },
    },
    deletedTransaction: {
      findMany: ({
        where,
        select,
      }: {
        where: { accountId: string; dedupHash: { in: string[] } };
        select?: Record<string, boolean>;
      }) =>
        Promise.resolve(
          tombs
            .filter(
              (t) => t.accountId === where.accountId && where.dedupHash.in.includes(t.dedupHash),
            )
            .map((t) => pick(t, select)),
        ),
      upsert: ({
        where,
        create,
        update,
      }: {
        where: { accountId_dedupHash: { accountId: string; dedupHash: string } };
        create: { accountId: string; dedupHash: string };
        update: { deletedAt: Date };
      }) => {
        const key = where.accountId_dedupHash;
        const existing = tombs.find(
          (t) => t.accountId === key.accountId && t.dedupHash === key.dedupHash,
        );
        if (existing) {
          existing.deletedAt = update.deletedAt;
          return Promise.resolve(existing);
        }
        const row: TombRow = { ...create, id: `tomb-${++seq}`, deletedAt: new Date() };
        tombs.push(row);
        return Promise.resolve(row);
      },
    },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  };

  // The categorizer an import files through, answering that it filed nothing: this file is
  // about what a manual row, a deletion and an import do to one another, and the filing
  // itself is held by import.service.test.ts and import-categorizes.live.test.ts.
  const filing = {
    autoCategorize: () => Promise.resolve({ scanned: 0, categorized: 0, byCategory: {} }),
  };

  return {
    txs,
    tombs,
    transactions: new TransactionsService(prisma as never),
    imports: new ImportService(prisma as never, filing as never),
  };
}

/** A canonical line, as the import surface takes them. */
const line = (date: string, amount: string, label: string) => ({ date, amount, label });

describe('TransactionsService.create: entering by hand', () => {
  it('writes an operation born manual, with its cents intact', async () => {
    const { transactions, txs } = makeStore();
    const row = await transactions.create('u1', {
      accountId: 'acc-1',
      date: '2026-07-15',
      amount: '-12.30',
      label: 'Cafe du coin',
      type: 'debit',
      fee: '0.50',
      tax: '0.10',
      categoryId: 'cat-1',
    });

    expect(row).toMatchObject({
      date: '2026-07-15',
      amount: '-12.30',
      label: 'Cafe du coin',
      type: 'debit',
      fee: '0.50',
      tax: '0.10',
      categoryId: 'cat-1',
      categoryName: 'Alimentation',
      accountName: 'Compte courant',
    });
    expect(txs[0]!.source).toBe('manual');
    // The column is stored and not handed back: `toRow` leaves it out, so the provenance
    // the schema comment describes never reaches the browser and only the export keeps it.
    expect(row).not.toHaveProperty('source');
    // Not a content hash: nothing of the date, the amount or the label is in it.
    expect(txs[0]!.dedupHash.startsWith('manual:')).toBe(true);
    expect(txs[0]!.dedupHash).not.toContain('2026-07-15');
  });

  it('accepts the same operation twice on one account: the two coffees', async () => {
    const { transactions, txs } = makeStore();
    const cafe = {
      accountId: 'acc-1',
      date: '2026-07-15',
      amount: '-5.00',
      label: 'Cafe',
    };
    const first = await transactions.create('u1', cafe);
    const second = await transactions.create('u1', cafe);

    // Both survive: this is what the unique (accountId, dedupHash) index refuses on a
    // content hash, and the reason a manual fingerprint hashes nothing.
    expect(txs).toHaveLength(2);
    expect(first.id).not.toBe(second.id);
    expect(txs[0]!.dedupHash).not.toBe(txs[1]!.dedupHash);
    expect(txs.every((r) => r.amount === '-5.00' && r.label === 'Cafe')).toBe(true);
  });

  it('refuses a category belonging to somebody else', async () => {
    const { transactions, txs } = makeStore();
    await expect(
      transactions.create('u1', {
        accountId: 'acc-1',
        date: '2026-07-15',
        amount: '-5.00',
        label: 'Cafe',
        categoryId: 'cat-2',
      }),
    ).rejects.toThrow();
    expect(txs).toHaveLength(0);
  });

  it("refuses a currency other than the account's, which every total would sum as euros", async () => {
    const { transactions, txs } = makeStore();
    const cafe = { accountId: 'acc-1', date: '2026-07-15', amount: '-5.00', label: 'Cafe' };
    await expect(transactions.create('u1', { ...cafe, currency: 'USD' })).rejects.toThrow(
      BadRequestException,
    );
    expect(txs).toHaveLength(0);
    await transactions.create('u1', { ...cafe, currency: 'eur' });
    expect(txs[0]!.currency).toBe('EUR');
  });

  it("refuses another reader's account", async () => {
    const { transactions, txs } = makeStore();
    await expect(
      transactions.create('u1', {
        accountId: 'acc-2',
        date: '2026-07-15',
        amount: '-5.00',
        label: 'Cafe',
      }),
    ).rejects.toThrow();
    expect(txs).toHaveLength(0);
  });
});

/**
 * What the edit form refuses before the service ever runs, through the pipeline the
 * server actually installs (whitelist + forbidNonWhitelisted + transform).
 */
async function refusedFields(payload: object): Promise<string[]> {
  const errors = await validate(plainToInstance(PatchTransactionDto, payload), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((e) => e.property).sort();
}

describe('TransactionsService.update: editing an imported row', () => {
  it('edits the reachable columns without touching the four others', async () => {
    const { transactions, imports, txs } = makeStore();
    await imports.importCanonical('u1', 'acc-1', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    const before = { ...txs[0]! };

    const row = await transactions.update('u1', before.id, {
      date: '2026-06-28',
      amount: '-43.75',
      label: 'Boulangerie Paul',
      type: 'debit',
      fee: '1.25',
      tax: '0.15',
      categoryId: 'cat-1',
    });

    expect(row).toMatchObject({
      date: '2026-06-28',
      amount: '-43.75',
      label: 'Boulangerie Paul',
      type: 'debit',
      fee: '1.25',
      tax: '0.15',
      categoryId: 'cat-1',
    });
    // The four columns the edit does not reach, all four still where they started.
    expect(txs[0]!.dedupHash).toBe(before.dedupHash);
    expect(txs[0]!.dedupHash).toBe('2026-07-01|-42.5|boulangerie');
    expect(txs[0]!.source).toBe('import');
    expect(txs[0]!.accountId).toBe('acc-1');
    expect(before.currency).toBe('EUR');
    expect(txs[0]!.currency).toBe('EUR');
  });

  it('re-importing the same statement after an edit creates no duplicate', async () => {
    const { transactions, imports, txs } = makeStore();
    const releve = [line('2026-07-01', '-42.50', 'Boulangerie')];
    await imports.importCanonical('u1', 'acc-1', releve);

    await transactions.update('u1', txs[0]!.id, {
      date: '2026-06-28',
      amount: '-43.75',
      label: 'Boulangerie Paul',
    });
    const again = await imports.importCanonical('u1', 'acc-1', releve);

    // The frozen fingerprint is what makes this recognition possible: recomputed, the
    // edited row would answer to nothing and the statement would be written twice.
    expect(again).toMatchObject({ received: 1, imported: 0, skipped: 1, duplicates: 1 });
    expect(txs).toHaveLength(1);
    expect(txs[0]!.label).toBe('Boulangerie Paul');
  });

  it('an absent key leaves the column alone, a null clears a clearable one', async () => {
    const { transactions, txs } = makeStore();
    await transactions.create('u1', {
      accountId: 'acc-1',
      date: '2026-07-15',
      amount: '-5.00',
      label: 'Cafe',
      fee: '0.50',
      categoryId: 'cat-1',
    });

    await transactions.update('u1', txs[0]!.id, { amount: '-6.00' });
    expect(txs[0]).toMatchObject({ fee: '0.50', categoryId: 'cat-1', amount: '-6.00' });

    await transactions.update('u1', txs[0]!.id, { fee: null, categoryId: null });
    expect(txs[0]).toMatchObject({ fee: null, categoryId: null, label: 'Cafe' });
  });

  /**
   * The other half of that sentence. `date`, `amount` and `label` are NOT NULL, so there
   * is no such thing as clearing them; a null on one of the three passes `@IsOptional`
   * untouched, because it skips its rules on a null as well as on an absent key. `amount`
   * and `label` then reach the column and come back a 500, and `date` does not even get
   * that far: `new Date(null)` is 1970-01-01, so the operation leaves the month it
   * belonged to without a word.
   */
  it('refuses a null on the three columns that cannot be cleared', async () => {
    expect(await refusedFields({ date: null })).toEqual(['date']);
    expect(await refusedFields({ amount: null })).toEqual(['amount']);
    expect(await refusedFields({ label: null })).toEqual(['label']);
    // The four that can be, and an empty body, still pass.
    expect(await refusedFields({ type: null, fee: null, tax: null, categoryId: null })).toEqual([]);
    expect(await refusedFields({})).toEqual([]);
    expect(await refusedFields({ date: '2026-07-15', amount: '-5.00', label: 'Cafe' })).toEqual([]);
  });

  // Through the pipe the server actually installs, because that is where the status of
  // the answer is decided, and because the date is the one whose old ending was silent:
  // a refusal here is a 400, and the epoch never reaches the column.
  it('answers 400 on a null date rather than dating the operation to 1970', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    await expect(
      pipe.transform({ date: null }, { type: 'body', metatype: PatchTransactionDto }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform({ date: '2026-07-15' }, { type: 'body', metatype: PatchTransactionDto }),
    ).resolves.toEqual({ date: '2026-07-15' });
  });

  /**
   * Four columns are unreachable here, not two: `dedupHash` and `source`, and also
   * `accountId`, frozen because every dedup lookup and every gravestone is the pair
   * `(accountId, dedupHash)`, and `currency`, which `create` accepts and nothing here can
   * correct afterwards.
   *
   * Unreachable here means refused, not dropped, because the pipe runs with
   * `forbidNonWhitelisted`: a body naming one of the four comes back a 400. That is what
   * makes the list checkable, and what makes this test fail if a fifth column joins the
   * DTO or one of these four leaves it.
   */
  it('refuses the four columns the edit does not reach, one by one', async () => {
    expect(await refusedFields({ dedupHash: 'force' })).toEqual(['dedupHash']);
    expect(await refusedFields({ source: 'manual' })).toEqual(['source']);
    expect(await refusedFields({ accountId: 'acc-2' })).toEqual(['accountId']);
    expect(await refusedFields({ currency: 'USD' })).toEqual(['currency']);
    // And the seven it does join, all at once, still pass.
    expect(
      await refusedFields({
        date: '2026-07-15',
        amount: '-5.00',
        label: 'Cafe',
        type: 'debit',
        fee: '0.50',
        tax: '0.10',
        categoryId: 'cat-1',
      }),
    ).toEqual([]);
  });

  it("refuses another reader's operation", async () => {
    const { transactions, imports, txs } = makeStore();
    await imports.importCanonical('u2', 'acc-2', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    await expect(transactions.update('u1', txs[0]!.id, { label: 'Detourne' })).rejects.toThrow();
    expect(txs[0]!.label).toBe('Boulangerie');
  });
});

describe('TransactionsService.remove: the deletion and its gravestone', () => {
  it('really deletes the row and records its fingerprint', async () => {
    const { transactions, imports, txs, tombs } = makeStore();
    await imports.importCanonical('u1', 'acc-1', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    const hash = txs[0]!.dedupHash;

    await transactions.remove('u1', txs[0]!.id);

    // A real delete, not a flag: nothing is left to filter out on the 30 read paths.
    expect(txs).toHaveLength(0);
    expect(tombs).toHaveLength(1);
    expect(tombs[0]).toMatchObject({ accountId: 'acc-1', dedupHash: hash });
  });

  it('re-importing the same statement does not resurrect the deleted row', async () => {
    const { transactions, imports, txs } = makeStore();
    const releve = [
      line('2026-07-01', '-42.50', 'Boulangerie'),
      line('2026-07-02', '2500.00', 'Salaire'),
    ];
    await imports.importCanonical('u1', 'acc-1', releve);
    const bakery = txs.find((r) => r.label === 'Boulangerie')!;
    await transactions.remove('u1', bakery.id);

    const again = await imports.importCanonical('u1', 'acc-1', releve);

    expect(txs.map((r) => r.label)).toEqual(['Salaire']);
    expect(again.imported).toBe(0);
    // The refused line lands in `skipped`, alongside the ordinary duplicate, and is
    // named apart from it: one was already there, the other was deleted on purpose.
    expect(again).toMatchObject({
      received: 2,
      imported: 0,
      skipped: 2,
      duplicates: 1,
      deleted: 1,
    });
  });

  it('the dry run announces exactly what the import will write', async () => {
    const { transactions, imports, txs } = makeStore();
    const releve = [
      line('2026-07-01', '-42.50', 'Boulangerie'),
      line('2026-07-02', '2500.00', 'Salaire'),
      line('2026-07-03', '-7.90', 'Cafe'),
    ];
    await imports.importCanonical('u1', 'acc-1', releve);
    await transactions.remove('u1', txs.find((r) => r.label === 'Boulangerie')!.id);

    // A batch holding all three: one deleted on purpose, two already there, none new.
    const dryRun = await imports.reconcile('u1', 'acc-1', releve);
    expect(dryRun).toMatchObject({ total: 3, new: 0, duplicates: 2, deleted: 1 });
    // The deleted line is not counted as new, and the report says why in so many words.
    expect(dryRun.questions.some((q) => q.includes('supprimées'))).toBe(true);
    // Nothing was written by the dry run.
    expect(txs).toHaveLength(2);

    const real = await imports.importCanonical('u1', 'acc-1', releve);

    // The point of the pair: what the review announced is what the write did.
    expect(real.imported).toBe(dryRun.new);
    expect(real.duplicates).toBe(dryRun.duplicates);
    expect(real.deleted).toBe(dryRun.deleted);
    expect(txs).toHaveLength(2);
  });

  it('the dry run and the import agree on a fresh batch too', async () => {
    const { imports, txs } = makeStore();
    const releve = [
      line('2026-07-01', '-42.50', 'Boulangerie'),
      line('2026-07-02', '2500.00', 'Salaire'),
    ];

    // The control: with no gravestone in the way the two still report the same split, so
    // the agreement above is not the deleted count happening to cancel a wrong `new`.
    const dryRun = await imports.reconcile('u1', 'acc-1', releve);
    expect(dryRun).toMatchObject({ total: 2, new: 2, duplicates: 0, deleted: 0 });

    const real = await imports.importCanonical('u1', 'acc-1', releve);
    expect(real.imported).toBe(dryRun.new);
    expect(real.deleted).toBe(dryRun.deleted);
    expect(txs).toHaveLength(2);
  });

  it('deletes a hand-entered row, which falls like the others', async () => {
    const { transactions, txs, tombs } = makeStore();
    const row = await transactions.create('u1', {
      accountId: 'acc-1',
      date: '2026-07-15',
      amount: '-5.00',
      label: 'Cafe',
    });

    await transactions.remove('u1', row.id);

    expect(txs).toHaveLength(0);
    // Tombstoned uniformly, one code path. The fingerprint is unique by construction, so
    // this gravestone can never match an import: harmless, and simpler than a special case.
    expect(tombs).toHaveLength(1);
    expect(tombs[0]!.dedupHash.startsWith('manual:')).toBe(true);
  });

  it("refuses another reader's operation", async () => {
    const { transactions, imports, txs, tombs } = makeStore();
    await imports.importCanonical('u2', 'acc-2', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    await expect(transactions.remove('u1', txs[0]!.id)).rejects.toThrow();
    expect(txs).toHaveLength(1);
    expect(tombs).toHaveLength(0);
  });
});
