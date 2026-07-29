import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { formatEur } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ValuationService } from '../accounts/valuation.service';
import { PositionsService } from '../positions/positions.service';
import { NON_EXPENSE_CATEGORIES } from '../categories/categories.service';
import type { Recommendation, RecommendationsResponse, RecoSeverity } from './dto';

// Account types that make up the invested (equity/fund) bucket, where cost basis
// and fees are meaningful.
const INVESTED_TYPES = ['pea', 'av', 'cto'];

const SEVERITY_RANK: Record<RecoSeverity, number> = { warning: 0, info: 1, good: 2 };

/**
 * Rule-based advisory engine. It reads the user's real portfolio (allocation,
 * positions, trades, cash-flow) and emits deterministic, explainable
 * recommendations plus an overall health score. No external calls, no AI.
 */
@Injectable()
export class RecommendationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly valuation: ValuationService,
    private readonly positions: PositionsService,
  ) {}

  async build(userId: string): Promise<RecommendationsResponse> {
    const [v, pos] = await Promise.all([
      this.valuation.computeForUser(userId),
      this.positions.computeForUser(userId),
    ]);

    const net = new Decimal(v.netWorth.net);
    const gross = new Decimal(v.netWorth.gross);
    const byClass = new Map<string, Decimal>();
    for (const slice of v.allocation) byClass.set(slice.assetClass, new Decimal(slice.valueEur));
    const classValue = (c: string) => byClass.get(c) ?? new Decimal(0);
    const classShare = (c: string) =>
      gross.gt(0) ? classValue(c).div(gross).mul(100).toNumber() : 0;

    const recos: Recommendation[] = [];
    const healths: number[] = []; // 0..1 per applied dimension, averaged into the score
    const add = (r: Recommendation, health?: number) => {
      recos.push(r);
      if (health != null) healths.push(health);
    };

    this.diversification(pos, add);
    await this.liquidity(userId, net, classValue('cash'), add);
    await this.regularity(userId, add);
    this.crypto(classShare('crypto'), add);
    this.tax(v.accounts, add);
    await this.fees(userId, v.accounts, add);

    const score = healths.length
      ? Math.round((healths.reduce((a, b) => a + b, 0) / healths.length) * 100)
      : 100;

    recos.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    return { score, recommendations: recos };
  }

  /** Concentration risk: how much of the invested book sits in a single line. */
  private diversification(
    pos: Awaited<ReturnType<PositionsService['computeForUser']>>,
    add: (r: Recommendation, health?: number) => void,
  ): void {
    if (pos.positions.length === 0) return;
    // positions are sorted by descending value, so the first is the heaviest.
    const top = pos.positions[0]!;
    const w = top.weight;
    if (w > 50) {
      add(
        {
          id: 'diversification',
          category: 'diversification',
          severity: 'warning',
          title: 'Concentration élevée',
          metric: pct1(w),
          detail: `${top.name} pèse ${pct1(w)} de vos positions investies. Même s'il s'agit d'un fonds large, une ligne aussi dominante concentre le risque (émetteur, zone, style). Diversifier sur d'autres supports le réduirait.`,
        },
        0.35,
      );
    } else if (w > 25) {
      add(
        {
          id: 'diversification',
          category: 'diversification',
          severity: 'info',
          title: 'Diversification correcte',
          metric: pct1(w),
          detail: `Votre plus grosse ligne (${top.name}) représente ${pct1(w)} des positions. C'est réparti, gardez simplement un oeil sur cette concentration au fil des versements.`,
        },
        0.75,
      );
    } else {
      add(
        {
          id: 'diversification',
          category: 'diversification',
          severity: 'good',
          title: 'Bonne diversification',
          metric: pct1(w),
          detail: `Aucune ligne ne dépasse ${pct1(w)} de vos positions investies: le risque est bien réparti.`,
        },
        1,
      );
    }
  }

  /** Emergency fund: how many months of expenses the cash covers. */
  private async liquidity(
    userId: string,
    net: Decimal,
    cash: Decimal,
    add: (r: Recommendation, health?: number) => void,
  ): Promise<void> {
    const monthly = await this.avgMonthlyExpenses(userId);
    const cashShare = net.gt(0) ? cash.div(net).mul(100).toNumber() : 0;

    if (monthly.gt(0)) {
      const months = cash.div(monthly).toNumber();
      if (months < 3) {
        add(
          {
            id: 'liquidity',
            category: 'liquidity',
            severity: 'warning',
            title: 'Matelas de sécurité limité',
            metric: `${frOneDp(months)} mois`,
            detail: `Vos liquidités couvrent environ ${frOneDp(months)} mois de dépenses. Viser 3 à 6 mois offre une réserve confortable avant d'investir davantage.`,
          },
          0.4,
        );
      } else if (months > 18) {
        add(
          {
            id: 'liquidity',
            category: 'liquidity',
            severity: 'info',
            title: 'Liquidités abondantes',
            metric: `${Math.round(months)} mois`,
            detail: `Vos liquidités couvrent environ ${Math.round(months)} mois de dépenses (${pct0(cashShare)} du patrimoine), bien au-delà d'un matelas de 3 à 6 mois. Investir l'excédent le ferait travailler plutôt que de dormir.`,
          },
          0.7,
        );
      } else {
        add(
          {
            id: 'liquidity',
            category: 'liquidity',
            severity: 'good',
            title: 'Matelas de sécurité sain',
            metric: `${Math.round(months)} mois`,
            detail: `Vos liquidités couvrent environ ${Math.round(months)} mois de dépenses: une réserve saine sans excès dormant.`,
          },
          1,
        );
      }
      return;
    }

    // No usable expense history: judge on the cash share alone.
    if (cashShare > 40) {
      add(
        {
          id: 'liquidity',
          category: 'liquidity',
          severity: 'info',
          title: 'Part de liquidités élevée',
          metric: pct0(cashShare),
          detail: `Les liquidités représentent ${pct0(cashShare)} de votre patrimoine. Une fois votre matelas de sécurité constitué, investir l'excédent le ferait travailler.`,
        },
        0.7,
      );
    }
  }

  /** Investment regularity (dollar-cost averaging) over the last 12 months. */
  private async regularity(
    userId: string,
    add: (r: Recommendation, health?: number) => void,
  ): Promise<void> {
    const buys = await this.prisma.trade.findMany({
      where: { userId, side: 'buy' },
      select: { date: true },
    });
    if (buys.length === 0) return;

    const now = new Date();
    const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1));
    const months = new Set(
      buys.filter((b) => b.date >= cutoff).map((b) => b.date.toISOString().slice(0, 7)),
    );
    const n = months.size;

    if (n >= 6) {
      add(
        {
          id: 'regularity',
          category: 'regularity',
          severity: 'good',
          title: 'Investissement régulier',
          metric: `${n}/12 mois`,
          detail: `Vous avez investi sur ${n} des 12 derniers mois. La régularité lisse le point d'entrée et le risque de mauvais timing. Comme dit l'adage, « time in the market beats timing the market ».`,
        },
        1,
      );
    } else if (n >= 1) {
      add(
        {
          id: 'regularity',
          category: 'regularity',
          severity: 'info',
          title: 'Investissement irrégulier',
          metric: `${n}/12 mois`,
          detail: `Vous avez investi sur ${n} des 12 derniers mois. Un versement programmé (méthode DCA) lisserait le point d'entrée et automatiserait l'effort d'épargne.`,
        },
        0.65,
      );
    } else {
      add(
        {
          id: 'regularity',
          category: 'regularity',
          severity: 'info',
          title: 'Pas de versement récent',
          metric: '0/12 mois',
          detail: `Aucun achat investi sur les 12 derniers mois. Reprendre des versements réguliers, même modestes, accélère la capitalisation.`,
        },
        0.55,
      );
    }
  }

  /** Crypto exposure as a share of assets. */
  private crypto(share: number, add: (r: Recommendation, health?: number) => void): void {
    if (share < 0.5) return; // negligible, not worth a card
    if (share > 15) {
      add(
        {
          id: 'crypto',
          category: 'crypto',
          severity: 'warning',
          title: 'Exposition crypto élevée',
          metric: pct1(share),
          detail: `La crypto pèse ${pct1(share)} de vos actifs. C'est un actif très volatil: assurez-vous que ce montant reste supportable en cas de forte baisse.`,
        },
        0.5,
      );
    } else if (share >= 5) {
      add(
        {
          id: 'crypto',
          category: 'crypto',
          severity: 'info',
          title: 'Exposition crypto notable',
          metric: pct1(share),
          detail: `La crypto représente ${pct1(share)} de vos actifs. Une part mesurée est cohérente, tant qu'elle correspond à votre tolérance au risque.`,
        },
        0.8,
      );
    } else {
      add(
        {
          id: 'crypto',
          category: 'crypto',
          severity: 'good',
          title: 'Exposition crypto mesurée',
          metric: pct1(share),
          detail: `La crypto reste sous 5 % de vos actifs (${pct1(share)}): une exposition satellite raisonnable.`,
        },
        1,
      );
    }
  }

  /** PEA (5 years) and life-insurance (8 years) tax-maturity milestones. */
  private tax(
    accounts: Awaited<ReturnType<ValuationService['computeForUser']>>['accounts'],
    add: (r: Recommendation, health?: number) => void,
  ): void {
    const now = new Date();
    for (const a of accounts) {
      if (a.archived) continue;
      if ((a.type !== 'pea' && a.type !== 'av') || !a.openedAt) continue;
      const years = a.type === 'pea' ? 5 : 8;
      const label = a.type === 'pea' ? 'PEA' : 'assurance-vie';
      // Capitalized form for the start of a title (PEA stays PEA).
      const labelCap = a.type === 'pea' ? 'PEA' : 'Assurance-vie';
      const opened = new Date(a.openedAt);
      const mature = new Date(opened);
      mature.setUTCFullYear(mature.getUTCFullYear() + years);

      if (now >= mature) {
        add(
          {
            id: `tax-${a.id}`,
            category: 'tax',
            severity: 'good',
            title: `${labelCap} fiscalement mature`,
            metric: null,
            detail: `Ouvert le ${frDate(opened)}, votre ${label} a passé le cap des ${years} ans le ${frDate(mature)}: les gains sont exonérés d'impôt sur le revenu au retrait (prélèvements sociaux de ${a.type === 'pea' ? '18,6' : '17,2'} % toujours dus).`,
          },
          1,
        );
      } else {
        add(
          {
            id: `tax-${a.id}`,
            category: 'tax',
            severity: 'info',
            title: `${labelCap} : maturité fiscale à venir`,
            metric: frDate(mature),
            detail: `Ouvert le ${frDate(opened)}, votre ${label} atteint le cap fiscal des ${years} ans le ${frDate(mature)}. Éviter tout retrait avant cette date préserve l'antériorité fiscale du plan.`,
          },
          0.9,
        );
      }
    }
  }

  /** Cost of ownership on the invested book. */
  private async fees(
    userId: string,
    accounts: Awaited<ReturnType<ValuationService['computeForUser']>>['accounts'],
    add: (r: Recommendation, health?: number) => void,
  ): Promise<void> {
    const investedValue = accounts
      .filter((a) => INVESTED_TYPES.includes(a.type))
      .reduce((s, a) => s.plus(new Decimal(a.valueEur)), new Decimal(0));
    if (investedValue.lte(0)) return;

    const holdings = await this.prisma.holding.findMany({
      where: { account: { userId, type: { in: INVESTED_TYPES } } },
      select: { feesTotal: true },
    });
    const fees = holdings.reduce(
      (s, h) => s.plus(h.feesTotal ? new Decimal(h.feesTotal.toString()) : new Decimal(0)),
      new Decimal(0),
    );
    if (fees.lte(0)) return;

    const pct = fees.div(investedValue).mul(100).toNumber();
    add({
      id: 'fees',
      category: 'fees',
      severity: 'info',
      title: 'Coût de détention',
      metric: formatEur(fees.toFixed(2)),
      detail: `Vous avez payé ${formatEur(fees.toFixed(2))} de frais cumulés, soit ${pct1(pct)} de votre portefeuille investi. Privilégier des supports à faible TER limite ce coût sur le long terme.`,
    });
  }

  /** Average monthly expense over the last 12 months (real spend, internal transfers excluded). */
  private async avgMonthlyExpenses(userId: string): Promise<Decimal> {
    const now = new Date();
    const cutoff = new Date(
      Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate()),
    );
    const rows = await this.prisma.transaction.findMany({
      where: {
        account: { userId },
        amount: { lt: 0 },
        date: { gte: cutoff },
        NOT: { category: { is: { name: { in: [...NON_EXPENSE_CATEGORIES] } } } },
      },
      select: { amount: true },
    });
    if (rows.length === 0) return new Decimal(0);
    const total = rows.reduce(
      (s, r) => s.plus(new Decimal(r.amount.toString()).abs()),
      new Decimal(0),
    );
    return total.div(12);
  }
}

/** Percentage with one decimal, French comma. */
function pct1(n: number): string {
  return `${n.toFixed(1).replace('.', ',')} %`;
}

/** Percentage with no decimals. */
function pct0(n: number): string {
  return `${Math.round(n)} %`;
}

/** Plain number with one decimal, French comma. */
function frOneDp(n: number): string {
  return n.toFixed(1).replace('.', ',');
}

/** DD/MM/YYYY from a Date. */
function frDate(d: Date): string {
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${d.getUTCFullYear()}`;
}
