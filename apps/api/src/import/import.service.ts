import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { canonicalTransactionSchema, dedupKey, type CanonicalTransaction } from '@badlen/shared';
import { Decimal } from 'decimal.js';
import { PrismaService } from '../prisma/prisma.service';
import { CredentialsService } from '../credentials/credentials.service';
import { AiExtractService } from '../integrations/ai-extract.service';
import { parseCsv, type CsvMapping } from './csv-parser';
import type { StagedItemDto } from './dto';
import { msg } from '../common/errors';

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
}

@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: CredentialsService,
    private readonly ai: AiExtractService,
  ) {}

  async preview(userId: string, accountId: string, csv: string, mapping?: CsvMapping) {
    await this.ownedAccount(userId, accountId);
    const parsed = parseCsv(csv, mapping);
    const items = await this.buildItems(accountId, parsed.transactions);
    return {
      detected: parsed.detected,
      skipped: parsed.skipped,
      total: items.length,
      duplicates: items.filter((i) => i.isDuplicate).length,
      items,
    };
  }

  /** Extract transactions from a raw statement with the user's Claude key, then dedup as usual. */
  async aiPreview(
    userId: string,
    accountId: string,
    input: { content?: string; fileBase64?: string; mediaType?: string },
  ) {
    await this.ownedAccount(userId, accountId);
    const apiKey = await this.credentials.get(userId, 'claude');
    if (!apiKey) {
      throw new NotFoundException(msg('import.noClaudeKey'));
    }
    const transactions = await this.ai.extract(apiKey, {
      text: input.content,
      fileBase64: input.fileBase64,
      mediaType: input.mediaType,
    });
    const items = await this.buildItems(accountId, transactions);
    return {
      total: items.length,
      duplicates: items.filter((i) => i.isDuplicate).length,
      items,
    };
  }

  /** Classify each uploaded file (institution, account type, nature, period) to route it. */
  async triage(
    userId: string,
    files: { name: string; content?: string; fileBase64?: string; mediaType?: string }[],
  ) {
    const apiKey = await this.credentials.get(userId, 'claude');
    if (!apiKey) {
      throw new NotFoundException(msg('import.noClaudeKey'));
    }
    const results = await Promise.all(
      files.map(async (f) => {
        const triage = await this.ai.classify(apiKey, {
          text: f.content,
          fileBase64: f.fileBase64,
          mediaType: f.mediaType,
        });
        return { name: f.name, ...triage };
      }),
    );
    return { files: results };
  }

  async commit(userId: string, accountId: string, items: StagedItemDto[]) {
    await this.ownedAccount(userId, accountId);

    const data = items.map((t) => ({
      accountId,
      date: new Date(t.date),
      amount: t.amount,
      currency: t.currency ?? 'EUR',
      label: t.label,
      source: 'import',
      // Decimal columns accept a decimal string as-is; null when the source carried no fee/tax.
      fee: t.fee ?? null,
      tax: t.tax ?? null,
      dedupHash: t.dedupHash ?? dedupKey({ date: t.date, amount: t.amount, label: t.label }),
    }));

    const before = await this.prisma.transaction.count({ where: { accountId } });
    // ON CONFLICT DO NOTHING on the (accountId, dedupHash) unique index handles both
    // already-imported rows and duplicates within this batch.
    await this.prisma.transaction.createMany({ data, skipDuplicates: true });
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
    const res = await this.commit(userId, accountId, items as StagedItemDto[]);
    return { ...res, duplicates: items.filter((i) => i.isDuplicate).length };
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
      const key = `${e.date.toISOString().slice(0, 10)}|${Number(e.amount)}`;
      const arr = byDateAmount.get(key);
      if (arr) arr.push(e.label);
      else byDateAmount.set(key, [e.label]);
    }
    const fuzzy: { date: string; amount: string; label: string; existingLabels: string[] }[] = [];
    for (const it of items) {
      if (it.isDuplicate) continue;
      const matches = byDateAmount.get(`${it.date}|${Number(it.amount)}`);
      if (matches?.length) {
        fuzzy.push({ date: it.date, amount: it.amount, label: it.label, existingLabels: matches });
      }
    }

    const duplicates = items.filter((i) => i.isDuplicate).length;
    const fresh = items.length - duplicates;
    const uncategorized = items.filter((i) => !i.category).length;

    const questions: string[] = [];
    if (duplicates) {
      questions.push(
        `${duplicates} transaction(s) sont déjà présentes (doublons exacts) et seront ignorées à l'import. Confirmer ?`,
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
      uncategorized,
      range: { from, to },
      totals: {
        inflow: inflow.toFixed(2),
        outflow: outflow.toFixed(2),
        net: inflow.plus(outflow).toFixed(2),
      },
      existing: {
        count: existingCount,
        lastDate: last ? last.date.toISOString().slice(0, 10) : null,
      },
      fuzzy,
      questions,
      items,
    };
  }

  /** Attach dedup hashes and flag duplicates (intra-batch and against the DB). */
  private async buildItems(
    accountId: string,
    transactions: CanonicalTransaction[],
  ): Promise<PreviewItem[]> {
    const hashes = transactions.map((t) => dedupKey(t));
    const existing = await this.prisma.transaction.findMany({
      where: { accountId, dedupHash: { in: hashes } },
      select: { dedupHash: true },
    });
    const existingSet = new Set(existing.map((e) => e.dedupHash));

    const seen = new Set<string>();
    return transactions.map((t) => {
      const dedupHash = dedupKey(t);
      const isDuplicate = existingSet.has(dedupHash) || seen.has(dedupHash);
      seen.add(dedupHash);
      return {
        date: t.date,
        amount: t.amount,
        currency: t.currency ?? 'EUR',
        label: t.label,
        category: t.category,
        fee: t.fee,
        tax: t.tax,
        dedupHash,
        isDuplicate,
      };
    });
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!account) throw new NotFoundException(msg('account.notFound'));
    return account;
  }
}
