import { describe, it, expect } from 'vitest';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { emptyDatabase } from '../common/test-db';
import { ImportService } from '../import/import.service';
import { TransactionsService } from './transactions.service';
import { PatchTransactionDto } from './dto';

/**
 * Entering, editing and deleting an operation by hand, and what each of those three
 * gestures does to an import that comes after it.
 *
 * The two services share one database rather than being mocked apart, because
 * everything under test here is an interaction between them: the fingerprint an edit does
 * not move is the one the next import looks for, and the gravestone a deletion leaves is
 * read only by the import path. Fakes that assert on calls would let both sides drift
 * while every expectation still passed.
 *
 * The two constraints that are the subject are the schema's own: the unique index
 * `(accountId, dedupHash)` on Transaction, and the same unique pair on DeletedTransaction,
 * which the upsert lands on.
 */

type TxRow = {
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
};

type TombRow = {
  id: string;
  accountId: string;
  dedupHash: string;
  deletedAt: Date;
};

const ACCOUNTS = [
  { id: 'acc-1', userId: 'u1', name: 'Compte courant', type: 'checking', currency: 'EUR' },
  { id: 'acc-2', userId: 'u2', name: "Compte d'un autre", type: 'checking', currency: 'EUR' },
];
const CATEGORIES = [
  { id: 'cat-1', userId: 'u1', name: 'Alimentation' },
  { id: 'cat-2', userId: 'u2', name: "Categorie d'un autre" },
];

async function makeStore() {
  const { db, seed, sql } = await emptyDatabase();
  await seed(
    'User',
    ['u1', 'u2'].map((id) => ({
      id,
      email: `${id}@example.test`,
      username: id,
      passwordHash: 'x',
    })),
  );
  await seed('Account', ACCOUNTS);
  await seed('Category', CATEGORIES);

  // The categorizer an import files through, answering that it filed nothing: this file is
  // about what a manual row, a deletion and an import do to one another, and the filing
  // itself is held by import.service.test.ts and import-categorizes.live.test.ts.
  const filing = {
    autoCategorize: () => Promise.resolve({ scanned: 0, categorized: 0, byCategory: {} }),
  };

  return {
    txs: () =>
      sql<TxRow>(
        `SELECT "id", "accountId", "date", "amount", "currency", "label", "type", "fee", "tax",
                "categoryId", "source", "dedupHash", "createdAt"
         FROM "Transaction" ORDER BY "createdAt", "date"`,
      ),
    tombs: () =>
      sql<TombRow>(
        'SELECT "id", "accountId", "dedupHash", "deletedAt" FROM "DeletedTransaction" ORDER BY "deletedAt"',
      ),
    transactions: new TransactionsService(db),
    imports: new ImportService(db, filing as never),
  };
}

/** A canonical line, as the import surface takes them. */
const line = (date: string, amount: string, label: string) => ({ date, amount, label });

describe('TransactionsService.create: entering by hand', () => {
  it('writes an operation born manual, with its cents intact', async () => {
    const { transactions, txs } = await makeStore();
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
      amount: '-12.3',
      label: 'Cafe du coin',
      type: 'debit',
      fee: '0.5',
      tax: '0.1',
      categoryId: 'cat-1',
      categoryName: 'Alimentation',
      accountName: 'Compte courant',
    });
    const [stored] = await txs();
    expect(stored!.source).toBe('manual');
    // The column is stored and not handed back: `toRow` leaves it out, so the provenance
    // the schema comment describes never reaches the browser and only the export keeps it.
    expect(row).not.toHaveProperty('source');
    // Not a content hash: nothing of the date, the amount or the label is in it.
    expect(stored!.dedupHash.startsWith('manual:')).toBe(true);
    expect(stored!.dedupHash).not.toContain('2026-07-15');
  });

  it('accepts the same operation twice on one account: the two coffees', async () => {
    const { transactions, txs } = await makeStore();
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
    const rows = await txs();
    expect(rows).toHaveLength(2);
    expect(first.id).not.toBe(second.id);
    expect(rows[0]!.dedupHash).not.toBe(rows[1]!.dedupHash);
    expect(rows.every((r) => r.amount === '-5.00' && r.label === 'Cafe')).toBe(true);
  });

  it('refuses a category belonging to somebody else', async () => {
    const { transactions, txs } = await makeStore();
    await expect(
      transactions.create('u1', {
        accountId: 'acc-1',
        date: '2026-07-15',
        amount: '-5.00',
        label: 'Cafe',
        categoryId: 'cat-2',
      }),
    ).rejects.toThrow();
    expect(await txs()).toHaveLength(0);
  });

  it("refuses a currency other than the account's, which every total would sum as euros", async () => {
    const { transactions, txs } = await makeStore();
    const cafe = { accountId: 'acc-1', date: '2026-07-15', amount: '-5.00', label: 'Cafe' };
    await expect(transactions.create('u1', { ...cafe, currency: 'USD' })).rejects.toThrow(
      BadRequestException,
    );
    expect(await txs()).toHaveLength(0);
    await transactions.create('u1', { ...cafe, currency: 'eur' });
    expect((await txs())[0]!.currency).toBe('EUR');
  });

  it("refuses another reader's account", async () => {
    const { transactions, txs } = await makeStore();
    await expect(
      transactions.create('u1', {
        accountId: 'acc-2',
        date: '2026-07-15',
        amount: '-5.00',
        label: 'Cafe',
      }),
    ).rejects.toThrow();
    expect(await txs()).toHaveLength(0);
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
    const { transactions, imports, txs } = await makeStore();
    await imports.importCanonical('u1', 'acc-1', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    const [before] = await txs();

    const row = await transactions.update('u1', before!.id, {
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
    const [after] = await txs();
    expect(after!.dedupHash).toBe(before!.dedupHash);
    expect(after!.dedupHash).toBe('2026-07-01|-42.5|boulangerie');
    expect(after!.source).toBe('import');
    expect(after!.accountId).toBe('acc-1');
    expect(before!.currency).toBe('EUR');
    expect(after!.currency).toBe('EUR');
  });

  it('re-importing the same statement after an edit creates no duplicate', async () => {
    const { transactions, imports, txs } = await makeStore();
    const releve = [line('2026-07-01', '-42.50', 'Boulangerie')];
    await imports.importCanonical('u1', 'acc-1', releve);

    await transactions.update('u1', (await txs())[0]!.id, {
      date: '2026-06-28',
      amount: '-43.75',
      label: 'Boulangerie Paul',
    });
    const again = await imports.importCanonical('u1', 'acc-1', releve);

    // The frozen fingerprint is what makes this recognition possible: recomputed, the
    // edited row would answer to nothing and the statement would be written twice.
    expect(again).toMatchObject({ received: 1, imported: 0, skipped: 1, duplicates: 1 });
    const rows = await txs();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.label).toBe('Boulangerie Paul');
  });

  it('an absent key leaves the column alone, a null clears a clearable one', async () => {
    const { transactions, txs } = await makeStore();
    await transactions.create('u1', {
      accountId: 'acc-1',
      date: '2026-07-15',
      amount: '-5.00',
      label: 'Cafe',
      fee: '0.50',
      categoryId: 'cat-1',
    });

    const [row] = await txs();
    await transactions.update('u1', row!.id, { amount: '-6.00' });
    expect((await txs())[0]).toMatchObject({ fee: '0.50', categoryId: 'cat-1', amount: '-6.00' });

    await transactions.update('u1', row!.id, { fee: null, categoryId: null });
    expect((await txs())[0]).toMatchObject({ fee: null, categoryId: null, label: 'Cafe' });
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
    const { transactions, imports, txs } = await makeStore();
    await imports.importCanonical('u2', 'acc-2', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    const [theirs] = await txs();
    await expect(transactions.update('u1', theirs!.id, { label: 'Detourne' })).rejects.toThrow();
    expect((await txs())[0]!.label).toBe('Boulangerie');
  });
});

describe('TransactionsService.remove: the deletion and its gravestone', () => {
  it('really deletes the row and records its fingerprint', async () => {
    const { transactions, imports, txs, tombs } = await makeStore();
    await imports.importCanonical('u1', 'acc-1', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    const [row] = await txs();
    const hash = row!.dedupHash;

    await transactions.remove('u1', row!.id);

    // A real delete, not a flag: nothing is left to filter out on the 30 read paths.
    expect(await txs()).toHaveLength(0);
    const graves = await tombs();
    expect(graves).toHaveLength(1);
    expect(graves[0]).toMatchObject({ accountId: 'acc-1', dedupHash: hash });
  });

  it('re-importing the same statement does not resurrect the deleted row', async () => {
    const { transactions, imports, txs } = await makeStore();
    const releve = [
      line('2026-07-01', '-42.50', 'Boulangerie'),
      line('2026-07-02', '2500.00', 'Salaire'),
    ];
    await imports.importCanonical('u1', 'acc-1', releve);
    const bakery = (await txs()).find((r) => r.label === 'Boulangerie')!;
    await transactions.remove('u1', bakery.id);

    const again = await imports.importCanonical('u1', 'acc-1', releve);

    expect((await txs()).map((r) => r.label)).toEqual(['Salaire']);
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
    const { transactions, imports, txs } = await makeStore();
    const releve = [
      line('2026-07-01', '-42.50', 'Boulangerie'),
      line('2026-07-02', '2500.00', 'Salaire'),
      line('2026-07-03', '-7.90', 'Cafe'),
    ];
    await imports.importCanonical('u1', 'acc-1', releve);
    await transactions.remove('u1', (await txs()).find((r) => r.label === 'Boulangerie')!.id);

    // A batch holding all three: one deleted on purpose, two already there, none new.
    const dryRun = await imports.reconcile('u1', 'acc-1', releve);
    expect(dryRun).toMatchObject({ total: 3, new: 0, duplicates: 2, deleted: 1 });
    // The deleted line is not counted as new, and the report says why in so many words.
    expect(dryRun.questions.some((q) => q.includes('supprimées'))).toBe(true);
    // Nothing was written by the dry run.
    expect(await txs()).toHaveLength(2);

    const real = await imports.importCanonical('u1', 'acc-1', releve);

    // The point of the pair: what the review announced is what the write did.
    expect(real.imported).toBe(dryRun.new);
    expect(real.duplicates).toBe(dryRun.duplicates);
    expect(real.deleted).toBe(dryRun.deleted);
    expect(await txs()).toHaveLength(2);
  });

  it('the dry run and the import agree on a fresh batch too', async () => {
    const { imports, txs } = await makeStore();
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
    expect(await txs()).toHaveLength(2);
  });

  it('deletes a hand-entered row, which falls like the others', async () => {
    const { transactions, txs, tombs } = await makeStore();
    const row = await transactions.create('u1', {
      accountId: 'acc-1',
      date: '2026-07-15',
      amount: '-5.00',
      label: 'Cafe',
    });

    await transactions.remove('u1', row.id);

    expect(await txs()).toHaveLength(0);
    // Tombstoned uniformly, one code path. The fingerprint is unique by construction, so
    // this gravestone can never match an import: harmless, and simpler than a special case.
    const graves = await tombs();
    expect(graves).toHaveLength(1);
    expect(graves[0]!.dedupHash.startsWith('manual:')).toBe(true);
  });

  it("refuses another reader's operation", async () => {
    const { transactions, imports, txs, tombs } = await makeStore();
    await imports.importCanonical('u2', 'acc-2', [line('2026-07-01', '-42.50', 'Boulangerie')]);
    const [theirs] = await txs();
    await expect(transactions.remove('u1', theirs!.id)).rejects.toThrow();
    expect(await txs()).toHaveLength(1);
    expect(await tombs()).toHaveLength(0);
  });
});
