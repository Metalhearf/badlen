import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImportService } from './import.service';
import { collectRoutes } from '../common/controller-routes';

/**
 * What this file covers, and what covers the rest.
 *
 * This module has no controller: nothing in the browser reaches it directly. The manual
 * form is `apps/web/src/components/TransactionDialog.tsx`, opened from the transactions
 * page, and it calls `POST /transactions`.
 *
 * Three routes put an operation in the store today, and one pair of them reaches the
 * service below. `POST /transactions` takes a single operation behind the reader's
 * session: that is what the manual form sends, and `transactions/manual-entry.test.ts`
 * holds it, together with what an edit and a deletion do to an import that comes after.
 * `POST /v1/import` takes a batch behind an API key carrying `transactions:write`, and
 * `POST /v1/import/reconcile` is its dry run; those two delegate to `importCanonical`
 * and `reconcile` here, and this file is their test. `POST /data/import` restores an
 * export, writing its operations with its own `createMany` and reading the same
 * gravestones by its own `findMany`, so nothing of this service is on that path.
 *
 * The faux prisma holds rows in memory rather than asserting on calls, because the
 * numbers under test are differences the service reads back from the store:
 * `imported` is a count before against a count after, and the duplicate handling is
 * the unique (accountId, dedupHash) index doing its job.
 */
interface Row {
  id: string;
  accountId: string;
  date: Date;
  amount: string;
  label: string;
  dedupHash: string;
  categoryId?: string | null;
}

function makeService(opts: { account?: { id: string; name: string } | null; rows?: Row[] } = {}) {
  const rows: Row[] = [...(opts.rows ?? [])];
  const account =
    opts.account === undefined ? { id: 'acc-1', name: 'Compte courant' } : opts.account;

  const prisma = {
    account: { findFirst: vi.fn().mockResolvedValue(account) },
    transaction: {
      findMany: vi.fn(({ where, select }: any) => {
        let out = rows.filter((r) => r.accountId === where.accountId);
        if (where.dedupHash?.in) out = out.filter((r) => where.dedupHash.in.includes(r.dedupHash));
        if (where.categoryId === null) out = out.filter((r) => !r.categoryId);
        if (where.date?.gte)
          out = out.filter((r) => r.date >= where.date.gte && r.date <= where.date.lte);
        return Promise.resolve(
          out.map((r) => {
            const picked: Record<string, unknown> = {};
            for (const k of Object.keys(select ?? {})) picked[k] = (r as never)[k];
            return picked;
          }),
        );
      }),
      count: vi.fn(({ where }: any) =>
        Promise.resolve(rows.filter((r) => r.accountId === where.accountId).length),
      ),
      findFirst: vi.fn(({ where }: any) => {
        const mine = rows
          .filter((r) => r.accountId === where.accountId)
          .sort((a, b) => b.date.getTime() - a.date.getTime());
        return Promise.resolve(mine[0] ? { date: mine[0].date } : null);
      }),
      // skipDuplicates on the (accountId, dedupHash) unique index.
      createMany: vi.fn(({ data }: any) => {
        for (const d of data) {
          if (rows.some((r) => r.accountId === d.accountId && r.dedupHash === d.dedupHash))
            continue;
          rows.push({ id: `t${rows.length + 1}`, ...d });
        }
        return Promise.resolve({ count: 0 });
      }),
    },
    // Gravestones of deleted lines, read by both the commit and the dry run. Empty here:
    // what a non-empty one does to each is exercised in transactions/manual-entry.test.ts,
    // where the deletion that writes it and the imports that read it share one store.
    deletedTransaction: { findMany: vi.fn(() => Promise.resolve([])) },
  };
  // Every model the service reaches for, recorded on the way through. What an import
  // does *not* touch is a guarantee the achievement history milestones rest on, and
  // the only way to hold a negative like that is to watch the whole surface.
  const touched = new Set<string>();
  const watched = new Proxy(prisma, {
    get(target, key: string) {
      touched.add(key);
      return target[key as keyof typeof prisma];
    },
  });
  /**
   * The one categorizer, as the import reaches it. What it does with a row is the subject
   * of `transactions/transactions.service.test.ts` and of `import-categorizes.live.test.ts`;
   * what this file holds is which rows the import hands it.
   */
  const transactions = {
    autoCategorize: vi.fn((_userId: string, opts: { ids?: string[] }) =>
      Promise.resolve({ scanned: opts.ids?.length ?? 0, categorized: 0, byCategory: {} }),
    ),
  };
  // Prisma and the categorizer, and no extractor argument: the arity is asserted at the
  // foot of the file.
  const svc = new ImportService(watched as never, transactions as never);
  return { svc, prisma, rows, touched, transactions };
}

const tx = (date: string, amount: string, label: string) => ({ date, amount, label });

describe('ImportService: the ingestion path', () => {
  it('imports a batch into an account and answers how many rows it wrote', async () => {
    const { svc, rows } = makeService();
    const res = await svc.importCanonical('u1', 'acc-1', [
      tx('2026-07-01', '-42.50', 'Boulangerie'),
      tx('2026-07-02', '2500.00', 'Salaire'),
    ]);
    expect(res).toEqual({
      received: 2,
      imported: 2,
      skipped: 0,
      duplicates: 0,
      deleted: 0,
      categorized: 0,
    });
    expect(rows).toHaveLength(2);
    // The stored amount is the string it arrived as: a Decimal column, never a float.
    expect(rows.map((r) => r.amount)).toEqual(['-42.50', '2500.00']);
  });

  it('ignores a row already there without counting it as imported', async () => {
    const { svc } = makeService();
    const lot = [tx('2026-07-01', '-42.50', 'Boulangerie')];
    await svc.importCanonical('u1', 'acc-1', lot);

    const second = await svc.importCanonical('u1', 'acc-1', [
      ...lot,
      tx('2026-07-03', '-10.00', 'Cafe'),
    ]);
    expect(second).toEqual({
      received: 2,
      imported: 1,
      skipped: 1,
      duplicates: 1,
      deleted: 0,
      categorized: 0,
    });
  });

  /**
   * A bank statement carrying the same card payment twice on one day: two identical
   * debits, both real, which the printed balance proves by only coming out right when
   * both are counted.
   *
   * An identity of date, amount and label keeps one of them, so the account reads above
   * the bank and the only way out offered is to write something into the label, which is
   * lying in somebody's ledger to satisfy a database constraint. The rank within the
   * batch names them apart without touching the text: see `batchDedupKeys` in
   * @badlen/shared.
   */
  it('keeps both identical debits of the same day', async () => {
    const { svc, rows } = makeService();
    const hosting = tx('2026-07-30', '-14.95', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');
    const releve = [
      tx('2026-07-02', '2850.00', 'VIR SEPA SALAIRE'),
      tx('2026-07-15', '-1120.00', 'PRLV LOYER'),
      hosting,
      hosting,
    ];

    const res = await svc.importCanonical('u1', 'acc-1', releve);

    expect(res).toEqual({
      received: 4,
      imported: 4,
      skipped: 0,
      duplicates: 0,
      deleted: 0,
      categorized: 0,
    });
    expect(rows.filter((r) => r.label.includes('NUAGEBOX'))).toHaveLength(2);
    // The statement prints a total of debits, a total of credits and a new balance, and
    // the three only agree when both debits are counted. With one row kept, the account
    // reads above the bank by exactly the amount of the dropped one.
    const debits = rows.filter((r) => Number(r.amount) < 0);
    expect(debits.reduce((t, r) => t + Number(r.amount), 0).toFixed(2)).toBe('-1149.90');
    const solde = rows.reduce((total, r) => total + Number(r.amount), 18420);
    expect(solde.toFixed(2)).toBe('20120.10');
    // Two fingerprints, one per row: the first keeps the bare key, the second carries its
    // rank. None of it is written into the label, which stays the statement's.
    expect(rows.map((r) => r.dedupHash).filter((h) => h.includes('nuagebox'))).toEqual([
      '2026-07-30|-14.95|carte 26/07/26 nuagebox.com cb*0000',
      'dup2:2026-07-30|-14.95|carte 26/07/26 nuagebox.com cb*0000',
    ]);
    expect(rows.every((r) => !/#\d/.test(r.label))).toBe(true);
  });

  /**
   * The other half, without which the first would be a cure worse than the disease: the
   * rank depends on the batch alone, so the same statement imported again carries the
   * same fingerprints and adds nothing. The protection against a double import holds,
   * twin rows included.
   */
  it('adds nothing when the same statement, twin rows included, is imported again', async () => {
    const { svc, rows } = makeService();
    const hosting = tx('2026-07-30', '-14.95', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');
    const releve = [tx('2026-07-02', '2850.00', 'VIR SEPA SALAIRE'), hosting, hosting];
    await svc.importCanonical('u1', 'acc-1', releve);

    // And the order of the rows changes nothing: two indistinguishable rows cannot be
    // reordered in a way that counts, so the batch yields the same set of names.
    const again = await svc.importCanonical('u1', 'acc-1', [hosting, releve[0]!, hosting]);

    expect(again).toEqual({
      received: 3,
      imported: 0,
      skipped: 3,
      duplicates: 3,
      deleted: 0,
      categorized: 0,
    });
    expect(rows).toHaveLength(3);
  });

  /**
   * The third case, a corrected statement: the account already holds one of the two rows
   * and the batch brings two. The missing one goes in, the other is recognised.
   */
  it('completes a statement where only one of two twin rows was already there', async () => {
    const { svc, rows } = makeService();
    const hosting = tx('2026-07-30', '-14.95', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');
    await svc.importCanonical('u1', 'acc-1', [hosting]);

    const res = await svc.importCanonical('u1', 'acc-1', [hosting, hosting]);

    expect(res).toMatchObject({ received: 2, imported: 1, skipped: 1, duplicates: 1 });
    expect(rows).toHaveLength(2);
  });

  /**
   * The batch, handed to the reader's own rules.
   *
   * The engine is `TransactionsService.autoCategorize` and there is no second one here,
   * so what this holds is the set of rows it is given: the lines just written, and the
   * lines of the same statement the account already holds unfiled, which is the catch-up
   * a re-sent statement is entitled to. Never the one the reader has filed themselves,
   * which they filed and nothing here may take back.
   */
  it('hands the categorizer the batch, minus what the reader has already filed', async () => {
    const { svc, transactions } = makeService({
      rows: [
        {
          id: 'deja',
          accountId: 'acc-1',
          date: new Date('2026-09-01'),
          amount: '-12.40',
          label: 'CB RELAY GARE DE LYON',
          dedupHash: '2026-09-01|-12.4|cb relay gare de lyon',
          categoryId: 'c-resto',
        },
      ],
    });

    await svc.importCanonical('u1', 'acc-1', [
      tx('2026-09-01', '-12.40', 'CB RELAY GARE DE LYON'),
      tx('2026-09-02', '-31.90', 'CB MONOPRIX'),
    ]);

    expect(transactions.autoCategorize).toHaveBeenCalledTimes(1);
    const [userId, opts] = transactions.autoCategorize.mock.calls[0]!;
    expect(userId).toBe('u1');
    expect(opts.ids).toEqual(['t2']);
  });

  it('refuses an account the reader does not own', async () => {
    const { svc } = makeService({ account: null });
    await expect(
      svc.importCanonical('u1', 'acc-autre', [tx('2026-07-01', '-1.00', 'X')]),
    ).rejects.toThrow();
  });

  it('refuses a malformed batch instead of writing part of it', async () => {
    const { svc, rows } = makeService();
    await expect(
      svc.importCanonical('u1', 'acc-1', [{ date: '01/07/2026', amount: 'douze', label: '' }]),
    ).rejects.toThrow();
    expect(rows).toHaveLength(0);
  });

  it('writes no history point, even over ten years of statements', async () => {
    // The achievement catalogue must not promise that importing ten years of statements
    // gives the reader ten years of curve. It does not: the evolution chart
    // is drawn from NetWorthSnapshot, whose past is reconstructed from PriceHistory,
    // ManualBalance and Trade, and an import reaches none of the four. Ten yearly
    // statements here, and the models touched are still only the three below.
    const { svc, rows, touched } = makeService();
    const decade = Array.from({ length: 10 }, (_, i) =>
      tx(`${2016 + i}-03-15`, '-42.50', `Releve ${2016 + i}`),
    );
    const res = await svc.importCanonical('u1', 'acc-1', decade);

    expect(res.imported).toBe(10);
    expect(rows).toHaveLength(10);
    expect([...touched].sort()).toEqual(['account', 'deletedTransaction', 'transaction']);
    for (const model of ['netWorthSnapshot', 'priceHistory', 'manualBalance', 'trade']) {
      expect(touched.has(model)).toBe(false);
    }
  });
});

describe('ImportService.reconcile: the review before writing', () => {
  it('writes nothing and serves the batch totals: the dry run', async () => {
    const { svc, rows } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-02', '2500.00', 'Salaire'),
      tx('2026-07-01', '-42.50', 'Boulangerie'),
      tx('2026-07-03', '-7.50', 'Cafe'),
    ]);
    expect(rows).toHaveLength(0);
    expect(res.totals).toEqual({ inflow: '2500.00', outflow: '-50.00', net: '2450.00' });
    expect(res.range).toEqual({ from: '2026-07-01', to: '2026-07-03' });
    expect(res.new).toBe(3);
    expect(res.duplicates).toBe(0);
  });

  it('announces the exact duplicate and puts it in question', async () => {
    const { svc } = makeService();
    const deja = [tx('2026-07-01', '-42.50', 'Boulangerie')];
    await svc.importCanonical('u1', 'acc-1', deja);

    const res = await svc.reconcile('u1', 'acc-1', [...deja, tx('2026-07-05', '-9.00', 'Cafe')]);
    expect(res.duplicates).toBe(1);
    expect(res.new).toBe(1);
    expect(res.questions.some((q) => q.includes('doublons exacts'))).toBe(true);
  });

  it('flags a near-duplicate: same date, same amount, different label', async () => {
    const { svc } = makeService();
    await svc.importCanonical('u1', 'acc-1', [tx('2026-07-01', '-42.50', 'Boulangerie')]);

    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-01', '-42.50', 'BOULANGERIE PAUL'),
    ]);
    expect(res.duplicates).toBe(0);
    expect(res.fuzzy).toHaveLength(1);
    // The caller's own line, named so it can put it to its reader. The stored label it
    // collides with is not here, and is not even read: see the case below.
    expect(res.fuzzy[0]).toEqual({
      date: '2026-07-01',
      amount: '-42.50',
      label: 'BOULANGERIE PAUL',
    });
  });

  /**
   * What the dry run is allowed to know out loud.
   *
   * It is reached with `transactions:write` and that key is refused every read route, so
   * an answer carrying the account's name, how many operations it holds, the day of the
   * newest and the stored label of a line matching a guessed day and amount was the read
   * surface by another door. A day and an amount to the cent were the whole of the guess,
   * and twenty labels came back per request.
   */
  it('answers about the batch it was sent, never about the ledger it compared it to', async () => {
    const { svc, prisma } = makeService();
    await svc.importCanonical('u1', 'acc-1', [tx('2026-07-01', '-42.50', 'Taxe fonciere Paris')]);
    prisma.transaction.findMany.mockClear();

    const res = await svc.reconcile('u1', 'acc-1', [tx('2026-07-01', '-42.50', 'Impots')]);
    expect(res.relabeled).toBe(1);
    expect(JSON.stringify(res)).not.toContain('Taxe fonciere Paris');
    expect(JSON.stringify(res)).not.toContain('Compte courant');
    expect(Object.keys(res)).not.toContain('account');
    expect(Object.keys(res)).not.toContain('existing');
    // And the label never left the database either: a column not selected is a column no
    // later rewrite of this answer can put back in by accident.
    const selected = prisma.transaction.findMany.mock.calls.map(
      ([args]: [{ select?: Record<string, unknown> }]) => Object.keys(args.select ?? {}),
    );
    expect(selected.every((columns: string[]) => !columns.includes('label'))).toBe(true);
  });

  /**
   * Summed as floats (`Number(amount)`, `+=`, `.toFixed(2)`) the totals go wrong,
   * because `canonicalTransactionSchema` accepts any number of decimals. Past two,
   * the exact sum often lands on a half-cent, and there `toFixed(2)` on a float
   * arbitrates by the float's bits rather than rounding up. A random sweep over
   * three-decimal batches finds 4 of 39 reporting a total a cent out; this is one of
   * them, and it fails on the float version.
   */
  it('sums the totals to the exact cent, even past two decimals', async () => {
    const { svc } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-01', '127.498', 'A'),
      tx('2026-07-02', '161.115', 'B'),
      tx('2026-07-03', '124.639', 'C'),
      tx('2026-07-04', '-117.117', 'D'),
    ]);
    // Exact: 413.252 in, -117.117 out, 296.135 net -> half-cent, rounds up.
    expect(res.totals).toEqual({ inflow: '413.25', outflow: '-117.12', net: '296.14' });
  });

  it('rounds half a cent up rather than by the bits of a float', async () => {
    const { svc } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', [
      tx('2026-07-01', '177.525', 'A'),
      tx('2026-07-02', '-44.123', 'B'),
      tx('2026-07-03', '-155.858', 'C'),
      tx('2026-07-04', '-17.154', 'D'),
    ]);
    // -217.135 out -> -217.14, which the float sum reported as -217.13.
    expect(res.totals.outflow).toBe('-217.14');
  });

  /**
   * The dry run announces what the import will write, on the batch where the two used to
   * part. A commit that accepted a caller-supplied fingerprint and preferred it to its
   * own, where the dry run always recomputed one, lets a caller reviewing their batch
   * read something other than what will be written. Both go through `batchDedupKeys` on
   * the same batch, and the shortest batch that shows it is the twin one.
   */
  it('announces two writes on two twin rows, and writes two', async () => {
    const { svc, rows } = makeService();
    const hosting = tx('2026-07-30', '-14.95', 'CARTE 26/07/26 NUAGEBOX.COM CB*0000');

    const dryRun = await svc.reconcile('u1', 'acc-1', [hosting, hosting]);
    expect(dryRun).toMatchObject({ total: 2, new: 2, duplicates: 0, deleted: 0 });
    expect(dryRun.totals.outflow).toBe('-29.90');
    expect(rows).toHaveLength(0);

    const real = await svc.importCanonical('u1', 'acc-1', [hosting, hosting]);
    expect(real.imported).toBe(dryRun.new);
    expect(real.duplicates).toBe(dryRun.duplicates);
    expect(rows).toHaveLength(2);
    // And the fingerprints announced are the ones written, not a prediction: the report
    // no longer echoes the whole batch back, so the proof is the replay — sent again, the
    // same batch comes back flagged on the very rows the first send created.
    const replay = await svc.reconcile('u1', 'acc-1', [hosting, hosting]);
    expect(replay).toMatchObject({ total: 2, new: 0, duplicates: 2 });
    expect(replay.flagged.map((i) => i.dedupHash)).toEqual(rows.map((r) => r.dedupHash));
  });

  it('serves empty totals on an empty batch, bounding no range', async () => {
    const { svc } = makeService();
    const res = await svc.reconcile('u1', 'acc-1', []);
    expect(res.totals).toEqual({ inflow: '0.00', outflow: '0.00', net: '0.00' });
    expect(res.range).toEqual({ from: null, to: null });
  });

  /**
   * The report no longer echoes the batch back. On a year of operations it carried a
   * megabyte of answer — of the order of three hundred thousand tokens — out of the tool
   * the documentation tells a caller to use FIRST, every line of it a line that caller
   * had just sent. A full re-import is the case that makes it worst, and the one the
   * product tells people to try, so that is the case held here.
   */
  it('names a bounded sample of the flagged lines, whatever the size of the batch', async () => {
    const batch = Array.from({ length: 60 }, (_, i) =>
      tx(`2026-03-${String((i % 28) + 1).padStart(2, '0')}`, `-${i + 1}.00`, `Ligne ${i + 1}`),
    );
    const { svc } = makeService();
    await svc.importCanonical('u1', 'acc-1', batch);

    const replay = await svc.reconcile('u1', 'acc-1', batch);
    expect(replay).toMatchObject({ total: 60, new: 0, duplicates: 60 });
    // The counters carry the whole truth; the list is a sample a reader can be shown.
    expect(replay.flagged).toHaveLength(20);
    expect(replay.flagged.every((f) => f.isDuplicate)).toBe(true);
    // And it does not hand back what the caller sent: no currency, no fee, no tax.
    expect(Object.keys(replay.flagged[0]!).sort()).toEqual([
      'amount',
      'date',
      'dedupHash',
      'isDeleted',
      'isDuplicate',
      'label',
    ]);
  });
});

/**
 * What a refused batch says, which is the whole of what a caller has to work with.
 *
 * Whoever calls this is a model that has just read a statement for somebody. Told only
 * that the batch is in the wrong shape, it cannot know which of three hundred lines is at
 * fault, so it asks its reader for the document again or guesses. The report zod builds
 * was being thrown away at the `.success` check; these hold that it reaches the caller.
 */
describe('ImportService: what a refused batch is told', () => {
  const refused = async (batch: unknown) => {
    const { svc, rows } = makeService();
    const said = await svc.importCanonical('u1', 'acc-1', batch).then(
      () => null,
      (err: Error) => err.message,
    );
    // Atomic, and said so: a caller told nothing was written can correct and resend.
    expect(rows).toHaveLength(0);
    expect(said).toContain("Rien n'a été écrit");
    return said ?? '';
  };

  it('names the line and the day that does not exist', async () => {
    const batch = Array.from({ length: 40 }, (_, i) =>
      tx(`2026-01-${String(i + 1).padStart(2, '0')}`, '-10.00', `Ligne ${i + 1}`),
    );
    batch[23] = tx('2026-02-31', '-10.00', 'Ligne 24');
    expect(await refused(batch)).toContain(
      "Ligne 24 : le jour « 2026-02-31 » n'existe pas au calendrier.",
    );
  });

  it('tells a mis-shaped date from a day outside the window', async () => {
    expect(await refused([tx('2026-01-24T10:00:00Z', '-10.00', 'Horodatage')])).toContain(
      "Ligne 1 : la date « 2026-01-24T10:00:00Z » ne s'écrit pas AAAA-MM-JJ.",
    );
    expect(await refused([tx('2999-01-01', '-10.00', 'An 2999')])).toMatch(
      /Ligne 1 : la date « 2999-01-01 » sort de la fenêtre acceptée, du 1900-01-01 au /,
    );
  });

  /**
   * The bound `AddBalanceDto` has always had and this schema had not: the same outsized
   * figure was a clean 400 through one door and a numeric overflow — a 500 telling the
   * caller to try again — through the other.
   */
  it('names an amount past what a money column holds', async () => {
    expect(await refused([tx('2026-01-05', '9'.repeat(40), 'Trop grand')])).toContain(
      'Ligne 1 : le montant « 9999999999999999999999999999999999999999 » dépasse ' +
        "999999999999999999999999999999999999.99, le plus grand qu'une colonne monétaire retienne.",
    );
  });

  it('counts the lines it does not name, rather than answering as long as the batch', async () => {
    const said = await refused(
      Array.from({ length: 30 }, (_, i) => tx('2026-02-31', '-1.00', `Ligne ${i + 1}`)),
    );
    expect(said).toContain('Ligne 5 :');
    expect(said).not.toContain('Ligne 6 :');
    expect(said).toContain('… et 25 autres lignes en cause.');
  });

  it('names an empty label, which the batch cannot be read without', async () => {
    expect(await refused([tx('2026-01-05', '-10.00', '')])).toContain(
      'Ligne 1 : le libellé est vide.',
    );
  });

  /**
   * Nothing bounds the length of a value on the way in, so a refusal that quoted it whole
   * would be as long as whatever was sent — paid for twice, once by the caller's context
   * and once by whoever reads it.
   */
  it('quotes a long value in part rather than whole', async () => {
    const said = await refused([tx('x'.repeat(5000), '-10.00', 'Libellé')]);
    expect(said).toContain(`« ${'x'.repeat(60)}… »`);
    expect(said.length).toBeLessThan(400);
  });
});

/**
 * What this module is, held against what the repository says it is.
 *
 * There is no bank-CSV parser here, and no extractor that reads statements with the
 * reader's own Claude API key. Prose does not follow a deletion on its own, and a
 * sentence describing a two-stage pipeline with delimiter detection and an AI path can
 * sit in a dozen places at once: the architecture doc's import section, the README's
 * feature table and its promise about what leaves the machine, SECURITY.md's in-scope
 * list (which would send a researcher looking for a parser that is not there),
 * CONTRIBUTING's adapter list, the canonical schema's own docblock in the shared
 * package, the body-limit comment in main.ts, the operations ledger's pointer to an
 * Import page with no route, and the bug template's area picker.
 *
 * A deletion is exactly the change that leaves this kind of wreckage, because nothing
 * it removed is left to contradict the sentence. So the guard is on the absence: the
 * names of the deleted pieces, and every remaining mention of a CSV, held as an exact
 * list rather than a count. A new claim joins the list and fails; a denial that is
 * dropped leaves it and fails too, which is the direction a plain grep never covers.
 *
 * This file is excluded from both scans, since it has to spell the words it hunts for.
 * A false sentence written here escapes, and that is the one hole, stated rather than
 * hidden.
 */
describe('the import surface, against the prose that describes it', () => {
  const REPO = join(__dirname, '..', '..', '..', '..');
  const SELF = 'apps/api/src/import/import.service.test.ts';
  const TEXT = /\.(ts|tsx|mjs|js|json|md|yml|yaml|prisma|css|html)$/;

  /**
   * Tracked text files, not the working directory: a run of this mission leaves large
   * untracked notes at the root quoting the old prose as it discusses it. The lockfile
   * is dropped because base64 integrity hashes hit any short word by accident.
   */
  const scanned = execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8' })
    .split('\0')
    .filter((f) => f && f !== SELF && TEXT.test(f) && !f.endsWith('pnpm-lock.yaml'));

  const matching = (re: RegExp) =>
    scanned.filter((f) => re.test(readFileSync(join(REPO, f), 'utf8'))).sort();

  it('reads no file, takes no extractor, and offers the three methods the /v1 routes call', () => {
    // The code half of the claim. A parser coming back would land here first, as a fourth
    // public method or as a third constructor argument; the two it takes are the store
    // and the categorizer, neither of which reads anything.
    expect(Object.getOwnPropertyNames(ImportService.prototype)).toEqual([
      'constructor',
      'commit',
      'importCanonical',
      'reconcile',
      'file',
      'buildItems',
      'buriedHashes',
      'ownedAccount',
    ]);
    expect(ImportService.length).toBe(2);
  });

  it('names the deleted parser and extractor in one place, which says they are gone', () => {
    expect(scanned.length).toBeGreaterThan(200);
    // `@anthropic-ai` is in the sweep because the extractor's dependency left apps/api
    // with it: a manifest that takes it back is the surest sign the claim is live again.
    const deleted = [
      'csv' + '-parser',
      'ai' + '-extract',
      'AiExtract' + 'Service',
      'parse' + 'Csv',
    ];
    expect(matching(new RegExp([...deleted, '@anthropic' + '-ai'].join('|'), 'i'))).toEqual([
      // The adapter list, where the file name is now spelled out as deleted rather than
      // offered as somewhere to put provider logic.
      '.github/CONTRIBUTING.md',
    ]);
  });

  it('mentions a CSV nowhere but where it is denied, inventoried or a fixture name', () => {
    expect(matching(/\bcsv\b/i)).toEqual([
      '.github/SECURITY.md', // what a researcher may report: the JSON restore, no parser
      'apps/api/prisma/schema.prisma', // Transaction.source, and no table behind an import
      'apps/api/src/import/dto.ts', // the one DTO there is, and the ones there are not
      'apps/api/src/import/import.module.ts', // the routes it does not expose
      'apps/api/src/main.ts', // what the 25 MB body limit is really for
      'apps/web/src/i18n/locales/en/wealth.json', // the hub note: through MCP, not the web
      'apps/web/src/i18n/locales/fr/wealth.json',
      // The site's page on the one import route there is, which denies the parser to the
      // reader rather than to a contributor: the first thing somebody looks for is the
      // file drop, and the page has to say in its own words that there is none.
      'docs/src/content/docs/docs/automation/import-statements.md',
      // The architecture page: its import section, and the tables that stood behind it.
      // It is the denial aimed at a contributor rather than at a reader, which is why it
      // is the one that names what the pipeline does instead.
      'docs/src/content/docs/docs/contributing/architecture.md',
      // The site's FAQ, where "Where do I upload my CSV?" is the first question a
      // reader arrives with. It is the denial in the shortest form there is, and it
      // belongs in the inventory for the same reason the page it links to does.
      'docs/src/content/docs/docs/help/faq.md',
      // The site's Limitations page, which denies the parser to a reader deciding
      // whether to install: no CSV upload in the interface, the /v1 surface instead. It
      // also carries the argument on why nothing here signs in to a bank, which names the
      // file formats as the route that stays open to everybody when a connector cannot
      // be -- so it has to say in the same breath that this build reads none of them: a
      // reader who takes "files are the way" for an offer would go looking for the drop
      // zone the two reader-facing pages above deny.
      'docs/src/content/docs/docs/start-here/limits.md',
      // The site's roadmap, whose half for what is only under consideration names
      // statement import as the capability that is missing: naming the CSV, OFX or QIF
      // file a bank hands a reader is how it says which files nothing here reads, and it
      // sends them to the Limitations page above for what exists today. A want written
      // down with no date on it is the opposite of the claim this inventory hunts.
      'docs/src/content/docs/docs/start-here/roadmap.md',
      // The French half of the four denials above. The denial is the first thing a
      // francophone reader looks for too, so it is carried in both languages rather than
      // left to the English page: a translation that dropped it would leave the reader of
      // /fr/docs/ looking for a file drop this inventory says does not exist.
      'docs/src/content/docs/fr/docs/automation/import-statements.md',
      'docs/src/content/docs/fr/docs/contributing/architecture.md',
      'docs/src/content/docs/fr/docs/help/faq.md',
      'docs/src/content/docs/fr/docs/start-here/limits.md',
      // The French roadmap, which carries the same want: a capability named as missing in
      // one language only would leave the francophone reader a shorter future than the
      // English one, and this entry is what notices if the translation drops it.
      'docs/src/content/docs/fr/docs/start-here/roadmap.md',
      'packages/shared/src/canonical.ts', // whose job the normalising is
    ]);
  });
});

/**
 * The three ways an operation gets into the store, held against the head of this file.
 *
 * An absence is the claim that rots in the most expensive direction, because a reader
 * who believes it stops looking for the form.
 *
 * So both directions are pinned. The browser side asserts the exact set of files that
 * post a single operation, which empties if the form goes and lengthens if a second one
 * appears; and the API side asserts the exact set of declared routes whose path names an
 * import, which is what makes the head's `POST /data/import` and the two `/v1` routes a
 * list rather than a recollection. `POST /transactions` is asserted on its own, because
 * it is the one the sentence denied.
 */
describe('the routes an operation arrives by', () => {
  const REPO = join(__dirname, '..', '..', '..', '..');

  it('has one manual form in the web app, and it posts a single operation', () => {
    const web = execFileSync('git', ['ls-files', '-z', 'apps/web/src'], {
      cwd: REPO,
      encoding: 'utf8',
    })
      .split('\0')
      .filter((f) => f.endsWith('.tsx'));
    // The walk is worthless if it reads nothing, and git returns an empty list rather
    // than failing when the path moves.
    expect(web.length).toBeGreaterThan(20);

    const posting = web.filter((f) =>
      /api\.post\(\s*'\/transactions'/.test(readFileSync(join(REPO, f), 'utf8')),
    );
    expect(posting).toEqual(['apps/web/src/components/TransactionDialog.tsx']);
    // And it is reachable: the ledger of operations renders the dialog rather than leaving
    // it orphaned. That ledger left /transactions for a rail entry under /patrimoine, so it is
    // a component of that section now and no longer a page of its own.
    expect(
      readFileSync(join(REPO, 'apps/web/src/components/accounts/OperationsOverview.tsx'), 'utf8'),
    ).toContain('<TransactionDialog');
  });

  it('declares the single-operation route as well as the two that take a batch', () => {
    const routes = collectRoutes();
    expect(routes.length).toBeGreaterThan(50);
    expect(routes).toContain('POST /transactions');
    expect(routes.filter((r) => r.includes('/import')).sort()).toEqual([
      'POST /data/import', // the restore, which writes its rows without this service
      'POST /v1/import', // the batch the MCP tools push
      'POST /v1/import/reconcile', // its dry run
    ]);
  });
});
