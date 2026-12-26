import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  batchDedupKeys,
  canonicalTransactionSchema,
  transactionSearchText,
  type CanonicalTransaction,
} from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { toBig } from '../prisma/columns';
import { DB, type Db } from '../prisma/db';
import { TransactionsService } from '../transactions/transactions.service';
import { currentLocale } from '../common/request-locale';
import type { StagedItemDto } from './dto';
import { msg, msgWith } from '../common/errors';
import { writableAccount } from '../common/writable-account';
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

/** Flagged lines the dry run names before counters take over: echoing the whole batch cost a megabyte. */
const NAMED_LINES = 20;

/** Fresh, duplicate and deleted lines; the dry run and the commit both count through here. */
function split(items: PreviewItem[]): { fresh: number; duplicates: number; deleted: number } {
  const duplicates = items.filter((i) => i.isDuplicate).length;
  // Not also a duplicate, so a line both buried and present (after a restore) counts once.
  const deleted = items.filter((i) => !i.isDuplicate && i.isDeleted).length;
  return { fresh: items.length - duplicates - deleted, duplicates, deleted };
}

@Injectable()
export class ImportService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly transactions: TransactionsService,
  ) {}

  /** Write a batch, fingerprinted here by `batchDedupKeys` exactly as the dry run does. */
  async commit(userId: string, accountId: string, items: StagedItemDto[]) {
    await writableAccount(this.db, userId, accountId);

    // Identical lines of one statement are ranked apart; see `batchDedupKeys`.
    const hashes = batchDedupKeys(items);
    const data = items.map((t, i) => ({
      accountId,
      date: new Date(t.date),
      amount: toBig(t.amount),
      currency: t.currency ?? 'EUR',
      label: t.label,
      searchText: transactionSearchText(t.label),
      source: 'import',
      // Null when the source carried no fee/tax.
      fee: toBig(t.fee ?? null),
      tax: toBig(t.tax ?? null),
      dedupHash: hashes[i]!,
    }));

    // Gravestones: a line deleted after an earlier import must not come back with the next.
    const buried = await this.buriedHashes(
      accountId,
      data.map((d) => d.dedupHash),
    );
    const kept = data.filter((d) => !buried.has(d.dedupHash));

    const { Transaction } = this.db.orm.public;
    const count = async () =>
      (await Transaction.where({ accountId }).aggregate((a) => ({ n: a.count() }))).n;
    const before = await count();
    // The unique index skips lines the account already holds: the double-import protection.
    await Transaction.createAndCount(kept, { onConflict: 'skip' });
    const after = await count();

    const imported = after - before;
    return { received: items.length, imported, skipped: items.length - imported };
  }

  /**
   * Import already-extracted canonical transactions (e.g. from the MCP tool, where
   * Claude does the reading). Validates the payload, dedups and commits in one call.
   */
  async importCanonical(userId: string, accountId: string, transactions: unknown) {
    await writableAccount(this.db, userId, accountId);
    const parsed = canonicalTransactionSchema.array().safeParse(transactions);
    // The report, so the caller can repair the batch; see `canonicalRefusal`.
    if (!parsed.success) {
      throw new BadRequestException(canonicalRefusal(parsed.error, transactions));
    }
    const items = await this.buildItems(accountId, parsed.data);
    const res = await this.commit(userId, accountId, items);
    const { duplicates, deleted } = split(items);
    const categorized = await this.file(userId, accountId, items);
    return { ...res, duplicates, deleted, categorized };
  }

  /**
   * Dry run: what of this batch would be written, skipped or questioned, for an MCP client
   * to review. It answers about the caller's own lines only, never the ledger's, since a
   * write-only key may read nothing.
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

  /** `readsLines` false for a key without `transactions:read`: nothing compared with lines the caller did not send. */
  private async review(
    userId: string,
    accountId: string,
    transactions: unknown,
    readsLines = true,
  ) {
    await this.ownedAccount(userId, accountId);
    const parsed = canonicalTransactionSchema.array().safeParse(transactions);
    // The import's own schema and refusal, so the dry run refuses exactly what the write would.
    if (!parsed.success) {
      throw new BadRequestException(canonicalRefusal(parsed.error, transactions));
    }
    const items = await this.buildItems(accountId, parsed.data);

    const dates = items.map((i) => i.date).sort();
    const from = dates[0] ?? null;
    const to = dates[dates.length - 1] ?? null;

    // Decimal: past two decimals a float total rounds by its bits and lands a cent out.
    let inflow = new Decimal(0);
    let outflow = new Decimal(0);
    for (const i of items) {
      const a = new Decimal(i.amount);
      if (a.gte(0)) inflow = inflow.plus(a);
      else outflow = outflow.plus(a);
    }

    const last =
      readsLines &&
      (await this.db.orm.public.Transaction.where({ accountId })
        .orderBy((t) => t.date.desc())
        .select('date')
        .first());

    // Same date and amount, different label; the stored label is not echoed back.
    const rangeExisting =
      readsLines && from && to
        ? await this.db.orm.public.Transaction.where({ accountId })
            .where((t) => t.date.gte(new Date(from)))
            .where((t) => t.date.lte(new Date(to)))
            .select('date', 'amount')
            .all()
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
      range: { from, to },
      totals: {
        inflow: inflow.toFixed(2),
        outflow: outflow.toFixed(2),
        net: inflow.plus(outflow).toFixed(2),
      },
      // Every other field comes from comparing the batch with the stored ledger, which a key
      // without `transactions:read` must not learn: it would confirm guessed lines.
      questions: readsLines ? questions : [],
      ...(readsLines
        ? {
            new: fresh,
            duplicates,
            deleted,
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
            relabeled: fuzzy.length,
            fuzzy: fuzzy.slice(0, NAMED_LINES),
          }
        : {}),
    };
    return { report, items, overlap };
  }

  /** Runs the reader's rules over the batch's uncategorized rows, through the Categories page's engine. */
  private async file(userId: string, accountId: string, items: PreviewItem[]): Promise<number> {
    const written = await this.db.orm.public.Transaction.where({ accountId, categoryId: null })
      .where((t) => t.dedupHash.in(items.map((i) => i.dedupHash)))
      .select('id')
      .all();
    const res = await this.transactions.autoCategorize(userId, {
      ids: written.map((w) => w.id),
      locale: currentLocale(),
    });
    return res.categorized;
  }

  /** Fingerprints the batch as the commit does, flagging lines already held or deleted. */
  private async buildItems(
    accountId: string,
    transactions: CanonicalTransaction[],
  ): Promise<PreviewItem[]> {
    const hashes = batchDedupKeys(transactions);
    const [existing, buried] = await Promise.all([
      this.db.orm.public.Transaction.where({ accountId })
        .where((t) => t.dedupHash.in(hashes))
        .select('dedupHash')
        .all(),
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

  /** Which fingerprints have a gravestone; shared by commit and dry run. */
  private async buriedHashes(accountId: string, hashes: string[]): Promise<Set<string>> {
    const rows = await this.db.orm.public.DeletedTransaction.where({ accountId })
      .where((d) => d.dedupHash.in(hashes))
      .select('dedupHash')
      .all();
    return new Set(rows.map((r) => r.dedupHash));
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.db.orm.public.Account.where({ id, userId }).first();
    if (!account) throw new NotFoundException(msg('account.notFound'));
    return account;
  }
}
