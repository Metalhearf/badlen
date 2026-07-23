import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { canonicalTransactionSchema, dedupKey, type CanonicalTransaction } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CredentialsService } from '../credentials/credentials.service';
import { AiExtractService } from '../integrations/ai-extract.service';
import { parseCsv, type CsvMapping } from './csv-parser';
import type { StagedItemDto } from './dto';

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
      throw new NotFoundException('Aucune clé Claude configurée (voir Réglages)');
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
      throw new NotFoundException('Aucune clé Claude configurée (voir Réglages)');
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
      throw new BadRequestException('Transactions au mauvais format (schéma canonique attendu)');
    }
    const items = await this.buildItems(accountId, parsed.data);
    const res = await this.commit(userId, accountId, items as StagedItemDto[]);
    return { ...res, duplicates: items.filter((i) => i.isDuplicate).length };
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
    if (!account) throw new NotFoundException('Compte introuvable');
    return account;
  }
}
