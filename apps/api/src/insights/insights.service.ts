import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  computeWindowChange,
  formatEur,
  formatNumber,
  formatPct,
  assetClassPhrase,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { CategoriesService, EXCLUDE_NON_EXPENSE } from '../categories/categories.service';
import type { Locale } from '../common/locale';

// Approximate French net monthly SMIC (2026), used only as a relatable reference.
const SMIC_NET_MONTHLY = 1426;

type Tone = 'positive' | 'negative' | 'neutral' | 'brand';

// Card titles and detail sentences, per locale. Kept here (server side) rather
// than as i18n keys so the /v1 public API and the privacy euro-masking both keep
// working on a plain, ready-to-render string. Asset-class names stay in French by
// design (they are domain labels shared with the rest of the app).
const MSG = {
  fr: {
    netWorthTitle: 'Patrimoine net',
    netWorthDetail: (n: number) => `Réparti sur ${n} compte${n > 1 ? 's' : ''}.`,
    yearChangeTitle: 'Évolution sur 1 an',
    yearChangeDetail: (pct: string) => `${pct} % sur la période.`,
    investTitle: 'Plus-value latente investie',
    investDetailPos: (pct: string, months: string) =>
      `Soit ${pct} %, l'équivalent de ${months} mois de SMIC net.`,
    investDetailFlat: (pct: string) => `${pct} % sur votre prix de revient.`,
    allocationTitle: 'Classe dominante',
    allocationDetail: (cls: string, val: string) =>
      `${cls} pèse le plus dans votre patrimoine (${val}).`,
    topExpenseTitle: 'Plus grosses dépenses',
    expenseCount: (n: number) => `\u00d7${n}`,
    expenseCountHint: (n: number) => `${n} opérations`,
    topCategoryTitle: 'Postes de dépense principaux',
    completenessTitle: 'Données catégorisées',
    completenessDetail: (rem: number, total: number) =>
      `${rem} opération${rem > 1 ? 's' : ''} ${rem > 1 ? 'restent' : 'reste'} à catégoriser sur ${total}.`,
    unpriced: (n: number) =>
      n > 1
        ? `${n} lignes sans cours n'y sont pas comptées.`
        : `1 ligne sans cours n'y est pas comptée.`,
  },
  en: {
    netWorthTitle: 'Net worth',
    netWorthDetail: (n: number) => `Spread across ${n} account${n === 1 ? '' : 's'}.`,
    yearChangeTitle: 'Change over 1 year',
    yearChangeDetail: (pct: string) => `${pct} % over the period.`,
    investTitle: 'Unrealized gain (invested)',
    investDetailPos: (pct: string, months: string) =>
      `That is ${pct} %, about ${months} months of net minimum wage.`,
    investDetailFlat: (pct: string) => `${pct} % on your cost basis.`,
    allocationTitle: 'Dominant class',
    allocationDetail: (cls: string, val: string) =>
      `${cls} weighs the most in your wealth (${val}).`,
    topExpenseTitle: 'Biggest expenses',
    expenseCount: (n: number) => `\u00d7${n}`,
    expenseCountHint: (n: number) => `${n} transactions`,
    topCategoryTitle: 'Main spending categories',
    completenessTitle: 'Categorized data',
    completenessDetail: (rem: number, total: number) =>
      `${rem} of ${total} transaction${total === 1 ? '' : 's'} still to categorize.`,
    unpriced: (n: number) =>
      n > 1
        ? `${n} lines with no price are not counted in it.`
        : `1 line with no price is not counted in it.`,
  },
} as const;

export interface InsightCard {
  id: string;
  title: string;
  value: string;
  detail: string;
  tone: Tone;
  // Optional ranked list (e.g. top expenses): rendered as a medal podium instead
  // of the value + detail line. A line can carry a marker qualifying its figure:
  // `note` is the short form that is drawn beside the label without being part of
  // it, so it survives the truncation a long label meets, and `noteHint` is the
  // same thing said in full, for the tooltip and for whoever is listening.
  items?: { label: string; value: string; note?: string; noteHint?: string }[];
}

@Injectable()
export class InsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
    private readonly categories: CategoriesService,
  ) {}

  async build(
    userId: string,
    locale: Locale = 'fr',
  ): Promise<{ smicNetMonthly: number; cards: InsightCard[] }> {
    const m = MSG[locale];
    const v = await this.valuation.computeForUser(userId);
    const cards: InsightCard[] = [];

    // A line with no known price weighs zero in the valuation totals, so the three
    // cards below read as a portfolio that is smaller than it is rather than as one
    // that is partly unknown. Every card resting on those totals says so in its own
    // detail line: a card is read on its own, next to five others, so a single notice
    // sitting elsewhere in the grid would not reach the figure it qualifies.
    const unpriced = v.pricing.unpricedHoldings;
    const withGap = (detail: string) =>
      unpriced > 0 ? `${detail} ${m.unpriced(unpriced)}` : detail;

    // 1. Net worth headline.
    cards.push({
      id: 'net-worth',
      title: m.netWorthTitle,
      value: this.eur(v.netWorth.net, locale),
      detail: withGap(m.netWorthDetail(v.accounts.length)),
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
          title: m.yearChangeTitle,
          value: `${abs.gte(0) ? '+' : ''}${this.eur(change.abs, locale)}`,
          detail: m.yearChangeDetail(
            `${change.pct >= 0 ? '+' : ''}${this.num1(change.pct, locale)}`,
          ),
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
        title: m.investTitle,
        value: `${gain.gte(0) ? '+' : ''}${this.eur(gain.toFixed(2), locale)}`,
        detail: withGap(
          gain.gt(0)
            ? m.investDetailPos(this.num1(pct, locale), this.num1(months, locale))
            : m.investDetailFlat(this.num1(pct, locale)),
        ),
        tone: gain.gte(0) ? 'positive' : 'negative',
      });
    }

    // 4. Allocation highlight (largest asset class).
    if (v.allocation.length > 0) {
      const top = v.allocation[0]!;
      cards.push({
        id: 'allocation',
        title: m.allocationTitle,
        value: formatPct(top.pct, { decimals: 0, locale }),
        detail: withGap(
          m.allocationDetail(
            this.classLabel(top.assetClass, locale),
            this.eur(top.valueEur, locale),
          ),
        ),
        tone: 'neutral',
      });
    }

    // 5. Biggest expenses, grouped on the label rather than one line per transaction.
    // The question a top-three answers is "what costs me the most", not "which single
    // payment was largest", and paid one way the two instalments of the property tax
    // took two of the three slots to say the same word twice. Summed per label, the
    // slots hold three different things. Exclude non-expense categories (internal
    // transfers, savings/investment moves) so a euro shuffled between your own
    // accounts does not read as your biggest spend.
    const expenses = await this.prisma.transaction.groupBy({
      by: ['label'],
      where: {
        account: { userId },
        amount: { lt: 0 },
        // Keep uncategorized outflows, drop only the non-expense categories.
        ...EXCLUDE_NON_EXPENSE,
      },
      _sum: { amount: true },
      _count: { _all: true },
      orderBy: { _sum: { amount: 'asc' } }, // most negative total first
      take: 3,
    });
    if (expenses.length > 0) {
      const abs = (v: Decimal.Value) =>
        this.eur(new Decimal(v.toString()).abs().toFixed(2), locale);
      const short = (s: string) => (s.length > 34 ? `${s.slice(0, 33)}…` : s);
      // A summed line says how many payments it sums, so a total can never be read as
      // one payment. Beside the label rather than inside it, because the label is the
      // part that gets truncated when it is long, and a count is what would be lost.
      // A line standing for a single transaction says nothing extra.
      const items = expenses.map((e) => ({
        value: abs(e._sum.amount ?? 0),
        label: short(e.label),
        ...(e._count._all > 1
          ? { note: m.expenseCount(e._count._all), noteHint: m.expenseCountHint(e._count._all) }
          : {}),
      }));
      cards.push({
        id: 'top-expense',
        title: m.topExpenseTitle,
        value: abs(expenses[0]!._sum.amount ?? 0),
        detail: '',
        tone: 'neutral',
        items,
      });
    }

    // 6. Main spending categories, the top 3, shown as a small podium.
    const catSummary = await this.categories.summary(userId);
    if (catSummary.length > 0) {
      const items = catSummary
        .slice(0, 3)
        .map((c) => ({ value: this.eur(c.total, locale), label: c.name }));
      cards.push({
        id: 'top-category',
        title: m.topCategoryTitle,
        value: catSummary[0]!.name,
        detail: '',
        tone: 'neutral',
        items,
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
        title: m.completenessTitle,
        value: `${pct} %`,
        detail: m.completenessDetail(txTotal - categorized, txTotal),
        tone: pct >= 90 ? 'positive' : 'neutral',
      });
    }

    return { smicNetMonthly: SMIC_NET_MONTHLY, cards };
  }

  private eur(v: Decimal.Value, locale: Locale = 'fr'): string {
    return formatEur(v, { locale });
  }

  // A figure named inside a sentence that already carries its own "%": the
  // separator has to follow the reader's language, so the number goes through the
  // shared formatter rather than through toFixed, which always writes a point.
  private num1(v: Decimal.Value, locale: Locale = 'fr'): string {
    return formatNumber(v, { decimals: 1, locale });
  }

  // Sentence form: the card reads "Les liquidités pèsent le plus", so French
  // needs the article that English does not.
  private classLabel(c: string, locale: Locale = 'fr'): string {
    return assetClassPhrase(c, locale);
  }
}
