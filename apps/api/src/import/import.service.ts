import { Injectable, NotFoundException } from '@nestjs/common';
import { dedupKey } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { parseCsv, type CsvMapping } from './csv-parser';
import type { StagedItemDto } from './dto';

export interface PreviewItem {
  date: string;
  amount: string;
  currency: string;
  label: string;
  dedupHash: string;
  isDuplicate: boolean;
}

@Injectable()
export class ImportService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(userId: string, accountId: string, csv: string, mapping?: CsvMapping) {
    await this.ownedAccount(userId, accountId);
    const parsed = parseCsv(csv, mapping);

    const hashes = parsed.transactions.map((t) => dedupKey(t));
    const existing = await this.prisma.transaction.findMany({
      where: { accountId, dedupHash: { in: hashes } },
      select: { dedupHash: true },
    });
    const existingSet = new Set(existing.map((e) => e.dedupHash));

    const seen = new Set<string>();
    const items: PreviewItem[] = parsed.transactions.map((t) => {
      const dedupHash = dedupKey(t);
      const isDuplicate = existingSet.has(dedupHash) || seen.has(dedupHash);
      seen.add(dedupHash);
      return {
        date: t.date,
        amount: t.amount,
        currency: t.currency ?? 'EUR',
        label: t.label,
        dedupHash,
        isDuplicate,
      };
    });

    return {
      detected: parsed.detected,
      skipped: parsed.skipped,
      total: items.length,
      duplicates: items.filter((i) => i.isDuplicate).length,
      items,
    };
  }

  async commit(userId: string, accountId: string, items: StagedItemDto[]) {
    await this.ownedAccount(userId, accountId);

    const data = items.map((t) => ({
      accountId,
      date: new Date(t.date),
      amount: t.amount,
      currency: t.currency ?? 'EUR',
      label: t.label,
      source: 'csv',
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

  private async ownedAccount(userId: string, id: string) {
    const account = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!account) throw new NotFoundException('Compte introuvable');
    return account;
  }
}
