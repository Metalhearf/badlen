import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  batchDedupKeys,
  canonicalTransactionSchema,
  transactionSearchText,
  type CanonicalTransaction,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import type { StagedItemDto } from './dto';
import { msg } from '../common/errors';
import { compositeKey } from '../common/composite-key';
import { ymd } from '../common/date-utc';

export interface PreviewItem {
  date: string;
  amount: string;
  currency: string;
  label: string;
  category?: string;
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
  constructor(private readonly prisma: PrismaService) {}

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
    if (!parsed.success) {
      throw new BadRequestException(msg('import.badFormat'));
    }
    const items = await this.buildItems(accountId, parsed.data);
    const res = await this.commit(userId, accountId, items);
    // The same two counts `reconcile` announces, from the same function, so a caller that
    // reviewed a batch before writing it reads the same numbers afterwards.
    const { duplicates, deleted } = split(items);
    return { ...res, duplicates, deleted };
  }

  /**
   * Dry run: compare a batch of canonical transactions against the account without
   * writing anything, and return a reconciliation report (new vs duplicate vs
   * relabeled near-duplicate, totals, date range, existing-account context and
   * suggested clarifying questions). Lets an MCP client review and ask the user
   * before committing with importCanonical.
   */
  async reconcile(userId: string, accountId: string, transactions: unknown) {
    const account = await this.ownedAccount(userId, accountId);
    const parsed = canonicalTransactionSchema.array().safeParse(transactions);
    if (!parsed.success) {
      throw new BadRequestException(msg('import.badFormat'));
    }
    const items = await this.buildItems(accountId, parsed.data);

    const dates = items.map((i) => i.date).sort();
    const from = dates[0] ?? null;
    const to = dates[dates.length - 1] ?? null;

    // Decimal, not floats. `canonicalTransactionSchema` accepts any number of
    // decimals, and past two the exact sum often lands on a half-cent — where
    // `toFixed(2)` on a float arbitrates by the float's bits instead of rounding up.
    // A random sweep over three-decimal batches had 4 of 39 reporting one of these
    // totals a cent out, in the very function whose job is to let a caller check a
    // batch before writing it.
    let inflow = new Decimal(0);
    let outflow = new Decimal(0);
    for (const i of items) {
      const a = new Decimal(i.amount);
      if (a.gte(0)) inflow = inflow.plus(a);
      else outflow = outflow.plus(a);
    }

    const existingCount = await this.prisma.transaction.count({ where: { accountId } });
    const last = await this.prisma.transaction.findFirst({
      where: { accountId },
      orderBy: { date: 'desc' },
      select: { date: true },
    });

    // Relabeled near-duplicates: an existing entry with the same date and amount
    // but a different label (so a different dedup hash) as a would-be-new item.
    const rangeExisting =
      from && to
        ? await this.prisma.transaction.findMany({
            where: { accountId, date: { gte: new Date(from), lte: new Date(to) } },
            select: { date: true, amount: true, label: true },
          })
        : [];
    const byDateAmount = new Map<string, string[]>();
    for (const e of rangeExisting) {
      const key = compositeKey(ymd(e.date), String(Number(e.amount)));
      const arr = byDateAmount.get(key);
      if (arr) arr.push(e.label);
      else byDateAmount.set(key, [e.label]);
    }
    const fuzzy: { date: string; amount: string; label: string; existingLabels: string[] }[] = [];
    for (const it of items) {
      // Nothing to warn about on a line that will not be written either way.
      if (it.isDuplicate || it.isDeleted) continue;
      const matches = byDateAmount.get(compositeKey(it.date, String(Number(it.amount))));
      if (matches?.length) {
        fuzzy.push({ date: it.date, amount: it.amount, label: it.label, existingLabels: matches });
      }
    }

    // `fresh` is what the commit would write, counted by the function the commit itself
    // counts through: the dry run announces the outcome rather than a guess at it.
    const { fresh, duplicates, deleted } = split(items);
    const uncategorized = items.filter((i) => !i.category).length;

    const questions: string[] = [];
    if (duplicates) {
      questions.push(
        `${duplicates} transaction(s) sont déjà présentes (doublons exacts) et seront ignorées à l'import. Confirmer ?`,
      );
    }
    if (deleted) {
      questions.push(
        `${deleted} transaction(s) correspondent à des écritures que vous avez supprimées après un import précédent : elles ne seront pas réécrites.`,
      );
    }
    if (fuzzy.length) {
      questions.push(
        `${fuzzy.length} transaction(s) ont la même date et le même montant qu'une écriture existante mais un libellé différent (doublon possible re-libellé). Importer quand même ?`,
      );
    }
    if (uncategorized) {
      questions.push(
        `${uncategorized} transaction(s) sans catégorie. Lancer la catégorisation automatique ensuite ?`,
      );
    }
    if (last && from && new Date(from) <= last.date) {
      questions.push(
        `Le lot démarre le ${from} alors que le compte a déjà des écritures jusqu'au ${last.date
          .toISOString()
          .slice(0, 10)} : risque de chevauchement.`,
      );
    }

    return {
      accountId,
      account: account.name,
      total: items.length,
      new: fresh,
      duplicates,
      deleted,
      uncategorized,
      range: { from, to },
      totals: {
        inflow: inflow.toFixed(2),
        outflow: outflow.toFixed(2),
        net: inflow.plus(outflow).toFixed(2),
      },
      existing: {
        count: existingCount,
        lastDate: last ? ymd(last.date) : null,
      },
      fuzzy,
      questions,
      items,
    };
  }

  /**
   * Attach dedup hashes, flag duplicates against the store and flag the lines the reader
   * deleted after an earlier import, which the commit refuses to write.
   *
   * The hashes come from `batchDedupKeys`, the same call the commit makes on the same
   * batch, which is what keeps the dry run's report and the write in step. It also means
   * no two lines of one batch can share a fingerprint: identical lines are ranked apart,
   * so there is no such thing as an intra-batch duplicate. A statement carrying
   * the same operation twice carries it twice on purpose, and the account has to show it
   * twice or it no longer matches the bank.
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
        category: t.category,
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
