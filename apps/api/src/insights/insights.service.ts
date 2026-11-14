import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  computeWindowChange,
  formatEur,
  formatNumber,
  formatPct,
  percentSign,
  windowStart,
  assetClassSubject,
  type AssetClassSubject,
  type Locale,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { summarizeSpending } from '../categories/categories.service';
import { countedTransactions } from '../transactions/counted-transactions';
import { categorizedShare, countCategorized } from '../transactions/categorized-share';
import { ymd } from '../common/date-utc';

/**
 * The French net monthly SMIC, and the day it took effect.
 *
 * Somebody else revises this figure, at least once a year: the SMIC is raised every
 * 1 January and again whenever the consumer price index of the lowest-income fifth of
 * households gains 2 %. So the value is not the interesting part of this declaration, the
 * date is: `since` says whether the card below divides by this year's figure or by one
 * three raises old, and `smic-freshness.test.ts` turns red once it is far enough behind.
 * A comment naming a year is not a date.
 *
 * The gross is fixed by a text and the net is not. The arrete of 22 May 2026, JORF n°0121
 * of 24 May 2026 (Legifrance JORFTEXT000054126589), sets the hourly SMIC at 12.31 euros
 * from 1 June 2026, "soit 1 867,02 EUR mensuels sur la base de la duree legale du travail
 * de 35 heures hebdomadaires"; the government's announcement is the easier of the two to
 * open, https://www.info.gouv.fr/actualite/le-smic-revalorise-le-1er-juin-2026.
 *
 * The net is the gross less the employee's social contributions, which depend on the
 * contract, so every net SMIC in circulation is an estimate for a standard case.
 * `amount` is the one service-public.gouv.fr F2300 publishes for that case, given there
 * "a titre indicatif", and it checks out against the arrete's gross at the usual rate for
 * a non-cadre. The net is what the card wants: months of net SMIC only mean something
 * against the figure a reader recognises from the bottom of a payslip.
 *
 * No compiler and no test can say whether those texts exist or whether the net matches
 * them; the only possible check is somebody opening them, which is why the sources are
 * named rather than the figure copied across.
 *
 * `amount` is euros a month for the legal 35-hour week, net of social contributions and
 * before withholding tax.
 */
export const SMIC_NET_MONTHLY = {
  amount: 1477.93,
  /** The day this amount took effect, ISO. Read by the freshness test beside it. */
  since: '2026-06-01',
  /**
   * All three references, because only the first of them fixes anything: the arrete sets
   * the gross and the date, the government announcement restates that same raise in plain
   * words, and the portal publishes the net for a standard contract. See above.
   */
  source:
    'Arrete du 22 mai 2026 (JORF n°0121 du 24 mai 2026, JORFTEXT000054126589): ' +
    '12,31 EUR/h, 1 867,02 EUR brut/mois, en vigueur au 1er juin 2026. Annonce ' +
    'gouvernementale du meme relevement (+2,41 %): info.gouv.fr, ' +
    '"Le SMIC revalorise le 1er juin 2026", ' +
    'https://www.info.gouv.fr/actualite/le-smic-revalorise-le-1er-juin-2026. ' +
    'Net indicatif 1 477,93 EUR: service-public.gouv.fr F2300.',
} as const;

type Tone = 'positive' | 'negative' | 'neutral' | 'brand';

// Card titles and detail sentences, per locale. Kept here (server side) rather
// than as i18n keys so the /v1 public API and the privacy euro-masking both keep
// working on a plain, ready-to-render string.
const MSG = {
  fr: {
    netWorthTitle: 'Patrimoine net',
    netWorthDetail: (n: number) => `Réparti sur ${n} compte${n > 1 ? 's' : ''}.`,
    yearChangeTitle: 'Évolution sur 1 an',
    yearChangeTitleSince: (date: string) => `Évolution depuis le ${date}`,
    yearChangeDetail: (pct: string) => `${pct}\u202f% sur la période.`,
    investTitle: 'Plus-value latente investie',
    investDetailPos: (pct: string, months: string) =>
      `Soit ${pct}\u202f%, l'équivalent de ${months} mois de SMIC net.`,
    investDetailFlat: (pct: string) => `${pct}\u202f% sur votre prix de revient.`,
    allocationTitle: 'Classe dominante',
    allocationDetail: (cls: AssetClassSubject, val: string) =>
      `${cls.text} ${cls.plural ? 'pèsent' : 'pèse'} le plus dans votre patrimoine (${val}).`,
    topExpenseTitle: 'Plus grosses dépenses sur 1 an',
    expenseCount: (n: number) => `\u00d7${n}`,
    expenseCountHint: (n: number) => `${n} opérations`,
    topCategoryTitle: 'Postes de dépense principaux sur 1 an',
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
    yearChangeTitleSince: (date: string) => `Change since ${date}`,
    yearChangeDetail: (pct: string) => `${pct}% over the period.`,
    investTitle: 'Unrealized gain (invested)',
    investDetailPos: (pct: string, months: string) =>
      `That is ${pct}%, about ${months} months of net minimum wage.`,
    investDetailFlat: (pct: string) => `${pct}% on your cost basis.`,
    allocationTitle: 'Dominant class',
    allocationDetail: (cls: AssetClassSubject, val: string) =>
      `${cls.text} ${cls.plural ? 'weigh' : 'weighs'} the most in your wealth (${val}).`,
    topExpenseTitle: 'Biggest expenses over 1 year',
    expenseCount: (n: number) => `\u00d7${n}`,
    expenseCountHint: (n: number) => `${n} transactions`,
    topCategoryTitle: 'Main spending categories over 1 year',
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
  // `seedKey` is set where the line stands for a category, so a screen can decide
  // something per category without reading the name the reader is free to change.
  items?: {
    label: string;
    value: string;
    seedKey?: string | null;
    note?: string;
    noteHint?: string;
  }[];
}

@Injectable()
export class InsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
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
          date: ymd(s.date),
          value: s.net.toString(),
        })),
        '1y',
        new Date(),
      );
      if (change) {
        const abs = new Decimal(change.abs);
        cards.push({
          id: 'year-change',
          // A history younger than a year is measured over the days it has, and the
          // card is named after them: the wealth pill beside it on the same screen
          // says the same thing of the same measure. See `from` on `WindowChange`.
          title: change.from
            ? m.yearChangeTitleSince(this.day(change.from, locale))
            : m.yearChangeTitle,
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
        cost = cost.plus(new Decimal(a.valueEur).minus(a.cashEur ?? 0).minus(a.gainAbs));
      }
    }
    if (cost.gt(0)) {
      const pct = gain.div(cost).mul(100).toNumber();
      const months = gain.div(SMIC_NET_MONTHLY.amount);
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

    // 5. Biggest expenses, grouped on the label rather than one line per transaction:
    // the question a top-three answers is "what costs me the most" and not "which single
    // payment was largest", so the two instalments of a property tax must not take two
    // of the three slots to say one word twice.
    //
    // What counts as spending is `countedTransactions`, asked here rather than restated.
    // A `where` dropping the non-expense categories alone lets a transfer between the
    // reader's own two accounts read as a top expense, and the pairing that recognises
    // such a transfer is a comparison between two rows that cannot be said in SQL, so
    // the grouping comes back here with it.
    // The year the expenses ring opens on by default, not every year the ledger holds.
    const spending = await countedTransactions(this.prisma, userId, {
      outflowsOnly: true,
      from: windowStart(new Date(), '1y')!,
    });
    const expenses = this.biggestExpenses(spending);
    if (expenses.length > 0) {
      const abs = (v: Decimal.Value) =>
        this.eur(new Decimal(v.toString()).abs().toFixed(2), locale);
      const short = (s: string) => (s.length > 34 ? `${s.slice(0, 33)}…` : s);
      // A summed line says how many payments it sums, so a total can never be read as
      // one payment. Beside the label rather than inside it, because the label is the
      // part that gets truncated when it is long, and a count is what would be lost.
      // A line standing for a single transaction says nothing extra.
      const items = expenses.map((e) => ({
        value: abs(e.total),
        label: short(e.label),
        ...(e.count > 1
          ? { note: m.expenseCount(e.count), noteHint: m.expenseCountHint(e.count) }
          : {}),
      }));
      cards.push({
        id: 'top-expense',
        title: m.topExpenseTitle,
        value: abs(expenses[0]!.total),
        detail: '',
        tone: 'neutral',
        items,
      });
    }

    // 6. Main spending categories, the top 3, shown as a small podium. The same rows the
    // card above groups by label, grouped by category instead: two questions of one set,
    // read once, and they cannot disagree about what the reader spent.
    const catSummary = summarizeSpending(spending);
    if (catSummary.length > 0) {
      const items = catSummary
        .slice(0, 3)
        .map((c) => ({ value: this.eur(c.total, locale), label: c.name, seedKey: c.seedKey }));
      cards.push({
        id: 'top-category',
        title: m.topCategoryTitle,
        value: catSummary[0]!.name,
        detail: '',
        tone: 'neutral',
        items,
      });
    }

    // 7. Data completeness: how much of the transaction history is categorized. Counted
    // and rounded by `categorizedShare`, which is also what the two filing badges of
    // /progression are measured against: this card rounded up and the badge down, so a
    // reader at 79,6 % read "80 %" here and saw the 80 % badge unearned there.
    const filing = await countCategorized(this.prisma, userId);
    if (filing.total > 0) {
      const pct = categorizedShare(filing);
      cards.push({
        id: 'completeness',
        title: m.completenessTitle,
        value: `${pct}${percentSign(locale)}`,
        detail: m.completenessDetail(filing.total - filing.categorized, filing.total),
        tone: pct >= 90 ? 'positive' : 'neutral',
      });
    }

    return { smicNetMonthly: SMIC_NET_MONTHLY.amount, cards };
  }

  /**
   * The three labels this reader spends the most on, heaviest first, with how many
   * payments each total sums.
   *
   * A label is compared on the total it carries and not on the largest single payment
   * under it, which is what makes the podium answer "what costs me the most". Ties are
   * broken on the label so two equal totals never swap places between two loads of the
   * same page.
   */
  private biggestExpenses(
    rows: { label: string; amount: Decimal }[],
  ): { label: string; total: Decimal; count: number }[] {
    const byLabel = new Map<string, { label: string; total: Decimal; count: number }>();
    for (const row of rows) {
      const seen = byLabel.get(row.label);
      if (seen) {
        seen.total = seen.total.plus(row.amount.abs());
        seen.count += 1;
      } else {
        byLabel.set(row.label, { label: row.label, total: row.amount.abs(), count: 1 });
      }
    }
    return [...byLabel.values()]
      .sort((a, b) => b.total.comparedTo(a.total) || a.label.localeCompare(b.label))
      .slice(0, 3);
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

  // Numeric date, in the reader's order, as the recommendation cards write theirs.
  private day(iso: string, locale: Locale = 'fr'): string {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(iso));
  }

  // Sentence form: the article English does not want, and the number the verb agrees with.
  private classLabel(c: string, locale: Locale = 'fr'): AssetClassSubject {
    return assetClassSubject(c, locale);
  }
}
