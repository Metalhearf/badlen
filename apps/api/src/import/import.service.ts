import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  batchDedupKeys,
  canonicalTransactionSchema,
  transactionSearchText,
  type CanonicalTransaction,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionsService } from '../transactions/transactions.service';
import { currentLocale } from '../common/request-locale';
import type { StagedItemDto } from './dto';
import { msg, msgWith } from '../common/errors';
import { canonicalRefusal } from './canonical-refusal';
import { compositeKey } from '../common/composite-key';
import { ymd } from '../common/date-utc';

export interface PreviewItem {
  date: string;
  amount: string;
  currency: string;
  label: string;
  fee?: string;
  tax?: string;
  dedupHash: string;
  isDuplicate: boolean;
  /**
   * The reader deleted this exact line after an earlier import, so the commit refuses to
   * write it again. Distinct from `isDuplicate`, which says the line is already there.
   */
  isDeleted: boolean;
}

/**
 * How many flagged lines the dry run names before the counters take over.
 *
 * The report used to carry `items`: the whole batch, re-serialised, each line with its
 * fingerprint. On a year of operations that is a megabyte of answer — of the order of
 * three hundred thousand tokens poured into the conversation of the caller, by the tool
 * the documentation tells it to call FIRST, and every one of those lines is a line the
 * caller had just sent. What it cannot work out on its own is which of them this account
 * already holds and which it holds a gravestone for, so that is what the report names
 * now, and the counters beside it carry the rest. A full re-import would otherwise flag
 * every line and cost exactly what it cost before.
 */
const NAMED_LINES = 20;

/**
 * How a batch splits: what would be written, what is already there, and what was deleted
 * on purpose. The three add up to the batch, and the dry run and the real import both
 * count through here, which is what makes them agree on the same batch: `fresh` is
 * exactly what `commit` writes.
 */
function split(items: PreviewItem[]): { fresh: number; duplicates: number; deleted: number } {
  const duplicates = items.filter((i) => i.isDuplicate).length;
  // Counted among the lines that are not duplicates already, so nothing is counted twice
  // when a fingerprint is both buried and present (which only a restore can produce).
  const deleted = items.filter((i) => !i.isDuplicate && i.isDeleted).length;
  return { fresh: items.length - duplicates - deleted, duplicates, deleted };
}

@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionsService,
  ) {}

  /**
   * Write a batch. The fingerprints are computed here, from the batch, by
   * `batchDedupKeys`, and the caller has no say in them: a caller allowed to hand one
   * over is the only way the dry run below could announce something other than what this
   * writes. The dry run calls the same function on the same batch, so the two name every
   * line identically, and a caller that reviewed a batch reads back exactly what it
   * reviewed.
   */
  async commit(userId: string, accountId: string, items: StagedItemDto[]) {
    await this.ownedAccount(userId, accountId);

    // Two identical lines of the same statement are two distinct operations, and their
    // rank within the batch is what tells them apart; see `batchDedupKeys` for why the
    // rank lives in the fingerprint and never in the label.
    const hashes = batchDedupKeys(items);
    const data = items.map((t, i) => ({
      accountId,
      date: new Date(t.date),
      amount: t.amount,
      currency: t.currency ?? 'EUR',
      label: t.label,
      // The folded form the search reads. An imported line carries no note, so the label is
      // all there is to fold; the reader's own note joins it the first time they write one.
      searchText: transactionSearchText(t.label),
      source: 'import',
      // Decimal columns accept a decimal string as-is; null when the source carried no fee/tax.
      fee: t.fee ?? null,
      tax: t.tax ?? null,
      dedupHash: hashes[i]!,
    }));

    // Gravestones. A line the reader deleted after a first import must not come back
    // with the second import of the same statement, and since the deletion is a real
    // delete, this table is the only thing that remembers it. Import is the one surface
    // that consults it, here and in the dry run below: no read path has anything to
    // filter, the rows are gone.
    const buried = await this.buriedHashes(
      accountId,
      data.map((d) => d.dedupHash),
    );
    const kept = data.filter((d) => !buried.has(d.dedupHash));

    const before = await this.prisma.transaction.count({ where: { accountId } });
    // ON CONFLICT DO NOTHING on the (accountId, dedupHash) unique index: what it catches
    // is a line this account already holds, which is the whole of the double-import
    // protection. Two identical lines of this batch carry different fingerprints and
    // both land.
    await this.prisma.transaction.createMany({ data: kept, skipDuplicates: true });
    const after = await this.prisma.transaction.count({ where: { accountId } });

    const imported = after - before;
    return { received: items.length, imported, skipped: items.length - imported };
  }

  /**
   * Import already-extracted canonical transactions (e.g. from the MCP tool, where
   * Claude does the reading). Validates the payload, dedups and commits in one call.
   */
  async importCanonical(userId: string, accountId: string, transactions: unknown) {
    await this.ownedAccount(userId, accountId);
    const parsed = canonicalTransactionSchema.array().safeParse(transactions);
    // The report, not merely its verdict. See `canonicalRefusal`: a caller told only that
    // a batch is wrong has no way to repair it, and the thing that knows which line is at
    // fault is the object this used to drop on the floor.
    if (!parsed.success) {
      throw new BadRequestException(canonicalRefusal(parsed.error, transactions));
    }
    const items = await this.buildItems(accountId, parsed.data);
    const res = await this.commit(userId, accountId, items);
    // The same two counts `reconcile` announces, from the same function, so a caller that
    // reviewed a batch before writing it reads the same numbers afterwards.
    const { duplicates, deleted } = split(items);
    const categorized = await this.file(userId, accountId, items);
    return { ...res, duplicates, deleted, categorized };
  }

  /**
   * Dry run: compare a batch of canonical transactions against the account without
   * writing anything, and return a reconciliation report (new vs duplicate vs
   * relabeled near-duplicate, totals, date range and suggested clarifying questions).
   * Lets an MCP client review and ask the user before committing with importCanonical.
   *
   * It answers about the batch it was sent and not about the ledger it compared it
   * against: a key carrying `transactions:write` alone is refused every read route, and
   * this one used to hand it the account's name, how many operations it holds, the day
   * of the newest, and the stored label of every line matching a day and an amount the
   * caller had guessed. What the caller needs is which of ITS OWN lines would be
   * written, skipped or questioned, and that is the whole of what comes back.
   */
  async reconcile(userId: string, accountId: string, transactions: unknown, readsLines = true) {
    return (await this.review(userId, accountId, transactions, readsLines)).report;
  }

  /** The same report, with the verdict on each of the first `count` lines, which the statement screen lists. */
  async reconcileLines(userId: string, accountId: string, transactions: unknown, count: number) {
    const { report, items, overlap } = await this.review(userId, accountId, transactions);
    const lines = items.slice(0, count).map(({ date, amount, label, isDuplicate, isDeleted }) => ({
      date,
      amount,
      label,
      isDuplicate,
      isDeleted,
    }));
    // The screen words its own warnings: `questions` are written for an assistant to relay.
    return { ...report, lines, overlap };
  }

  /**
   * `readsLines` false, for a key without `transactions:read`: nothing that compares the
   * batch with lines the caller did not send, neither the near-duplicates nor the overlap.
   */
  private async review(
    userId: string,
    accountId: string,
    transactions: unknown,
    readsLines = true,
  ) {
    await this.ownedAccount(userId, accountId);
    const parsed = canonicalTransactionSchema.array().safeParse(transactions);
    // The same refusal the real import answers, from the same schema: a batch the dry run
    // takes is a batch the import takes, and a batch it turns down is turned down with
    // the lines named. A dry run that refused less precisely than the write it stands in
    // for would send the caller to the write to find out what is wrong.
    if (!parsed.success) {
      throw new BadRequestException(canonicalRefusal(parsed.error, transactions));
    }
    const items = await this.buildItems(accountId, parsed.data);

    const dates = items.map((i) => i.date).sort();
    const from = dates[0] ?? null;
    const to = dates[dates.length - 1] ?? null;

    // Decimal, not floats. `canonicalTransactionSchema` accepts any number of decimals,
    // and past two the exact sum often lands on a half-cent, where `toFixed(2)` on a
    // float arbitrates by the float's bits instead of rounding up. That puts a total a
    // cent out in the very function whose job is to let a caller check a batch before
    // writing it.
    let inflow = new Decimal(0);
    let outflow = new Decimal(0);
    for (const i of items) {
      const a = new Decimal(i.amount);
      if (a.gte(0)) inflow = inflow.plus(a);
      else outflow = outflow.plus(a);
    }

    const last =
      readsLines &&
      (await this.prisma.transaction.findFirst({
        where: { accountId },
        orderBy: { date: 'desc' },
        select: { date: true },
      }));

    // Relabeled near-duplicates: an existing entry with the same date and amount
    // but a different label (so a different dedup hash) as a would-be-new item. The
    // stored label is not read: the caller is told which of its own lines is in
    // question, which is what it has to put to its reader, and the label it would be
    // shown is one the same key is refused on GET /v1/transactions.
    const rangeExisting =
      readsLines && from && to
        ? await this.prisma.transaction.findMany({
            where: { accountId, date: { gte: new Date(from), lte: new Date(to) } },
            select: { date: true, amount: true },
          })
        : [];
    const byDateAmount = new Set(
      rangeExisting.map((e) => compositeKey(ymd(e.date), String(Number(e.amount)))),
    );
    const fuzzy: { date: string; amount: string; label: string }[] = [];
    for (const it of items) {
      // Nothing to warn about on a line that will not be written either way.
      if (it.isDuplicate || it.isDeleted) continue;
      if (byDateAmount.has(compositeKey(it.date, String(Number(it.amount))))) {
        fuzzy.push({ date: it.date, amount: it.amount, label: it.label });
      }
    }

    // `fresh` is what the commit would write, counted by the function the commit itself
    // counts through: the dry run announces the outcome rather than a guess at it.
    const { fresh, duplicates, deleted } = split(items);

    const questions: string[] = [];
    if (duplicates) questions.push(msgWith('reconcile.duplicatesAsk', String(duplicates)));
    if (deleted) questions.push(msgWith('reconcile.deletedSkipped', String(deleted)));
    if (fuzzy.length) questions.push(msgWith('reconcile.relabeledAsk', String(fuzzy.length)));
    const overlap = Boolean(last && from && new Date(from) <= last.date);
    if (overlap) questions.push(msgWith('reconcile.overlap', from!));

    const report = {
      accountId,
      total: items.length,
      new: fresh,
      duplicates,
      deleted,
      range: { from, to },
      totals: {
        inflow: inflow.toFixed(2),
        outflow: outflow.toFixed(2),
        net: inflow.plus(outflow).toFixed(2),
      },
      questions,
      // Enough to point the caller at its own line, and no echo of what it sent: the
      // currency, fee and tax of a line it wrote itself tell it nothing it did not know.
      flagged: items
        .filter((i) => i.isDuplicate || i.isDeleted)
        .slice(0, NAMED_LINES)
        .map(({ date, amount, label, dedupHash, isDuplicate, isDeleted }) => ({
          date,
          amount,
          label,
          dedupHash,
          isDuplicate,
          isDeleted,
        })),
      ...(readsLines ? { relabeled: fuzzy.length, fuzzy: fuzzy.slice(0, NAMED_LINES) } : {}),
    };
    return { report, items, overlap };
  }

  /**
   * File what has just been written, through the reader's own rules.
   *
   * The promise `canonicalTransactionSchema` makes in place of a `category` field: the
   * rules run over every operation whatever door it came in by. They run from the one
   * engine the Categories page button and the edit dialog run, narrowed to this batch,
   * because a second matcher here is exactly the duplication that field was refused for.
   *
   * The rows are looked up rather than carried out of `commit`, since `createMany`
   * returns counts and not ids. Uncategorized only, so a line this account already held
   * and the reader had filed is read by nothing here.
   */
  private async file(userId: string, accountId: string, items: PreviewItem[]): Promise<number> {
    const written = await this.prisma.transaction.findMany({
      where: { accountId, dedupHash: { in: items.map((i) => i.dedupHash) }, categoryId: null },
      select: { id: true },
    });
    const res = await this.transactions.autoCategorize(userId, {
      ids: written.map((w) => w.id),
      locale: currentLocale(),
    });
    return res.categorized;
  }

  /**
   * Attach dedup hashes, flag duplicates against the store and flag the lines the reader
   * deleted after an earlier import, which the commit refuses to write.
   *
   * The hashes come from `batchDedupKeys`, the same call the commit makes on the same
   * batch, which keeps the dry run's report and the write in step. It also means no two
   * lines of one batch can share a fingerprint: identical lines are ranked apart, so a
   * statement carrying the same operation twice carries it twice and the account shows it
   * twice, or it no longer matches the bank.
   */
  private async buildItems(
    accountId: string,
    transactions: CanonicalTransaction[],
  ): Promise<PreviewItem[]> {
    const hashes = batchDedupKeys(transactions);
    const [existing, buried] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { accountId, dedupHash: { in: hashes } },
        select: { dedupHash: true },
      }),
      this.buriedHashes(accountId, hashes),
    ]);
    const existingSet = new Set(existing.map((e) => e.dedupHash));

    return transactions.map((t, i) => {
      const dedupHash = hashes[i]!;
      return {
        date: t.date,
        amount: t.amount,
        currency: t.currency ?? 'EUR',
        label: t.label,
        fee: t.fee,
        tax: t.tax,
        dedupHash,
        isDuplicate: existingSet.has(dedupHash),
        isDeleted: buried.has(dedupHash),
      };
    });
  }

  /**
   * Which of these fingerprints have a gravestone on this account. The one lookup into
   * DeletedTransaction, shared by the commit and the dry run so neither can drift from
   * the other on what a batch will do.
   */
  private async buriedHashes(accountId: string, hashes: string[]): Promise<Set<string>> {
    const rows = await this.prisma.deletedTransaction.findMany({
      where: { accountId, dedupHash: { in: hashes } },
      select: { dedupHash: true },
    });
    return new Set(rows.map((r) => r.dedupHash));
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!account) throw new NotFoundException(msg('account.notFound'));
    return account;
  }
}
