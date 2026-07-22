import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { computeWindowChange, formatEur, ASSET_CLASS_LABEL } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { CategoriesService, NON_EXPENSE_CATEGORIES } from '../categories/categories.service';

// Approximate French net monthly SMIC (2026), used only as a relatable reference.
const SMIC_NET_MONTHLY = 1426;

export type Tone = 'positive' | 'negative' | 'neutral' | 'brand';

export interface InsightCard {
  id: string;
  title: string;
  value: string;
  detail: string;
  tone: Tone;
  // Optional ranked list (e.g. top expenses): rendered as a medal podium
  // instead of the value + detail line.
  items?: { label: string; value: string }[];
}

@Injectable()
export class InsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
    private readonly categories: CategoriesService,
  ) {}

  async build(userId: string): Promise<{ smicNetMonthly: number; cards: InsightCard[] }> {
    const v = await this.valuation.computeForUser(userId);
    const cards: InsightCard[] = [];

    // 1. Net worth headline.
    cards.push({
      id: 'net-worth',
      title: 'Patrimoine net',
      value: this.eur(v.netWorth.net),
      detail: `Réparti sur ${v.accounts.length} compte${v.accounts.length > 1 ? 's' : ''}.`,
      tone: 'brand',
    });

    // 2. Net worth change over the year (needs at least two snapshots).
    const snapshots = await this.prisma.netWorthSnapshot.findMany({
      where: { userId },
      orderBy: { date: 'asc' },
      select: { date: true, net: true },
    });
    if (snapshots.length >= 2) {
      const change = computeWindowChange(
        snapshots.map((s) => ({
          date: s.date.toISOString().slice(0, 10),
          value: s.net.toString(),
        })),
        '1y',
        new Date(),
      );
      if (change) {
        const abs = new Decimal(change.abs);
        cards.push({
          id: 'year-change',
          title: 'Évolution sur 1 an',
          value: `${abs.gte(0) ? '+' : ''}${this.eur(change.abs)}`,
          detail: `${change.pct >= 0 ? '+' : ''}${change.pct.toFixed(1)} % sur la période.`,
          tone: abs.gte(0) ? 'positive' : 'negative',
        });
      }
    }

    // 3. Unrealised investment gains (accounts that carry a cost basis).
    let gain = new Decimal(0);
    let cost = new Decimal(0);
    for (const a of v.accounts) {
      if (a.gainAbs !== null) {
        gain = gain.plus(a.gainAbs);
        cost = cost.plus(new Decimal(a.valueEur).minus(a.gainAbs));
      }
    }
    if (cost.gt(0)) {
      const pct = gain.div(cost).mul(100).toNumber();
      const months = gain.div(SMIC_NET_MONTHLY);
      cards.push({
        id: 'investment-gain',
        title: 'Plus-value latente investie',
        value: `${gain.gte(0) ? '+' : ''}${this.eur(gain.toFixed(2))}`,
        detail: gain.gt(0)
          ? `Soit ${pct.toFixed(1)} %, l'équivalent de ${months.toFixed(1)} mois de SMIC net.`
          : `${pct.toFixed(1)} % sur votre prix de revient.`,
        tone: gain.gte(0) ? 'positive' : 'negative',
      });
    }

    // 4. Allocation highlight (largest asset class).
    if (v.allocation.length > 0) {
      const top = v.allocation[0]!;
      cards.push({
        id: 'allocation',
        title: 'Classe dominante',
        value: `${top.pct.toFixed(0)} %`,
        detail: `${this.classLabel(top.assetClass)} pèse le plus dans votre patrimoine (${this.eur(top.valueEur)}).`,
        tone: 'neutral',
      });
    }

    // 5. Biggest expenses (largest individual outflows). Exclude non-expense
    // categories (internal transfers, savings/investment moves) so a euro
    // shuffled between your own accounts does not read as your biggest spend.
    const expenses = await this.prisma.transaction.findMany({
      where: {
        account: { userId },
        amount: { lt: 0 },
        // Keep uncategorized outflows, drop only the non-expense categories.
        NOT: { category: { is: { name: { in: [...NON_EXPENSE_CATEGORIES] } } } },
      },
      orderBy: { amount: 'asc' }, // most negative first
      take: 3,
      select: { label: true, amount: true, date: true },
    });
    if (expenses.length > 0) {
      const abs = (v: Decimal.Value) => this.eur(new Decimal(v.toString()).abs().toFixed(2));
      const short = (s: string) => (s.length > 34 ? `${s.slice(0, 33)}…` : s);
      const items = expenses.map((e) => ({ value: abs(e.amount), label: short(e.label) }));
      cards.push({
        id: 'top-expense',
        title: 'Plus grosses dépenses',
        value: abs(expenses[0]!.amount),
        detail: '',
        tone: 'neutral',
        items,
      });
    }

    // 6. Main spending category.
    const catSummary = await this.categories.summary(userId);
    if (catSummary.length > 0) {
      const top = catSummary[0]!;
      const total = catSummary.reduce((s, c) => s.plus(c.total), new Decimal(0));
      const pct = total.gt(0) ? new Decimal(top.total).div(total).mul(100).toNumber() : 0;
      cards.push({
        id: 'top-category',
        title: 'Poste de dépense principal',
        value: top.name,
        detail: `${this.eur(top.total)} (${pct.toFixed(0)} % de vos dépenses catégorisées).`,
        tone: 'neutral',
      });
    }

    // 7. Data completeness: how much of the transaction history is categorized.
    const [categorized, txTotal] = await Promise.all([
      this.prisma.transaction.count({ where: { account: { userId }, categoryId: { not: null } } }),
      this.prisma.transaction.count({ where: { account: { userId } } }),
    ]);
    if (txTotal > 0) {
      const pct = Math.round((categorized / txTotal) * 100);
      cards.push({
        id: 'completeness',
        title: 'Données catégorisées',
        value: `${pct} %`,
        detail: `${txTotal - categorized} opérations restent à catégoriser sur ${txTotal}.`,
        tone: pct >= 90 ? 'positive' : 'neutral',
      });
    }

    return { smicNetMonthly: SMIC_NET_MONTHLY, cards };
  }

  private eur(v: Decimal.Value): string {
    return formatEur(v);
  }

  private classLabel(c: string): string {
    return (ASSET_CLASS_LABEL as Record<string, string>)[c] ?? c;
  }
}
