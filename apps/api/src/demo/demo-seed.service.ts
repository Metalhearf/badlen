import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import type { AppConfig } from '../config/configuration';

// Months of history to synthesize. Anchored to the deploy date so the demo always
// looks current, whatever day it is spun up.
const MONTHS = 72;

/**
 * Seeds a read-only demonstration account with a realistic multi-asset portfolio:
 * checking, two savings books, PEA, life insurance, a securities account, crypto,
 * crowdlending and an SCPI. Frozen sample data, blocked from mutation by
 * ReadOnlyGuard. Runs once on boot when DEMO_SEED_ENABLED is set, and is a no-op
 * if a demo user already exists. Numbers are illustrative, not real.
 */
@Injectable()
export class DemoSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoSeedService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.get('DEMO_SEED_ENABLED', { infer: true })) return;
    const existing = await this.prisma.user.findFirst({ where: { isDemo: true } });
    if (existing) return;
    try {
      await this.seed();
      this.logger.log('Demo account seeded (login: demo / demo)');
    } catch (err) {
      this.logger.error('Demo seeding failed', err as Error);
    }
  }

  private async seed(): Promise<void> {
    const now = new Date();
    const monthDate = (age: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, 1));

    // --- price and value models, anchored so age 0 equals today's holdings ---
    const progress = (age: number) => (MONTHS - 1 - age) / (MONTHS - 1); // 0 oldest .. 1 today
    const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
    const gauss = (age: number, mu: number, sig2: number) => Math.exp(-((age - mu) ** 2) / sig2);
    const priceETF = (age: number) => lerp(60, 95, progress(age));
    const priceFund = (age: number) => lerp(130, 152, progress(age));
    const priceStock = (age: number) => lerp(140, 175, progress(age));
    const priceBTC = (age: number) => lerp(6000, 58000, progress(age)) * (1 + 1.1 * gauss(age, 38, 70));
    const priceETH = (age: number) => lerp(200, 2900, progress(age)) * (1 + 1.3 * gauss(age, 40, 80));

    const user = await this.prisma.user.create({
      data: {
        email: 'demo@badlen.app',
        username: 'demo',
        passwordHash: await argon2.hash('demo', { type: argon2.argon2id }),
        isDemo: true,
      },
    });
    const userId = user.id;

    // --- categories (defaults) ---
    const catNames = [
      'Alimentation', 'Logement', 'Transport', 'Loisirs', 'Santé', 'Abonnements',
      'Revenus', 'Impôts & taxes', 'Épargne & investissement', 'Autre',
    ];
    await this.prisma.category.createMany({ data: catNames.map((name) => ({ userId, name })) });
    const cats = await this.prisma.category.findMany({ where: { userId } });
    const catId = (name: string) => cats.find((c) => c.name === name)?.id ?? null;

    // --- assets ---
    const asset = (kind: string, name: string, extra: Record<string, unknown>) =>
      this.prisma.asset.create({ data: { userId, kind, name, ...extra } });
    const etf = await asset('etf', 'iShares Core MSCI World UCITS ETF', { isin: 'IE00B4L5Y983', ticker: 'IWDA' });
    const fund = await asset('fund', 'Fonds Multisupport Prudent', { isin: 'FR0010135103' });
    const stock = await asset('stock', 'Air Liquide', { isin: 'FR0000120073', ticker: 'AI' });
    const btc = await asset('crypto', 'Bitcoin', { ticker: 'BTC', coingeckoId: 'bitcoin' });
    const eth = await asset('crypto', 'Ethereum', { ticker: 'ETH', coingeckoId: 'ethereum' });

    // --- price history (monthly per asset) + a fresh point for today ---
    const priceRows: { assetId: string; date: Date; price: string }[] = [];
    const pushPrices = (assetId: string, fn: (age: number) => number) => {
      for (let age = MONTHS - 1; age >= 0; age--) {
        priceRows.push({ assetId, date: monthDate(age), price: fn(age).toFixed(8) });
      }
    };
    pushPrices(etf.id, priceETF);
    pushPrices(fund.id, priceFund);
    pushPrices(stock.id, priceStock);
    pushPrices(btc.id, priceBTC);
    pushPrices(eth.id, priceETH);
    await this.prisma.priceHistory.createMany({ data: priceRows });

    // --- accounts ---
    const acc = (name: string, type: string, extra: Record<string, unknown> = {}) =>
      this.prisma.account.create({ data: { userId, name, type, ...extra } });
    const checking = await acc('Compte courant', 'checking', { institution: 'BoursoBank', openedAt: monthDate(MONTHS - 1) });
    const livretA = await acc('Livret A', 'savings', { institution: 'BoursoBank' });
    const ldds = await acc('LDDS', 'savings', { institution: 'BoursoBank' });
    const pea = await acc('PEA', 'pea', { institution: 'Bourse Direct', openedAt: monthDate(54) });
    const av = await acc('Assurance-vie', 'av', { institution: 'Linxea', openedAt: monthDate(40) });
    const cto = await acc('Compte-titres', 'cto', { institution: 'Bourse Direct', openedAt: monthDate(48) });
    const crypto = await acc('Portefeuille crypto', 'crypto_wallet', { institution: 'Ledger' });
    const crowd = await acc('Crowdlending', 'crowdlending', { institution: 'La Première Brique', costBasis: '5000.00' });
    const scpi = await acc('SCPI', 'real_estate', { institution: 'Corum', costBasis: '25000.00' });

    // --- holdings (drive current valuation via latest price) ---
    const holding = (accountId: string, assetId: string, quantity: string, costBasis: string, feesTotal?: string) =>
      this.prisma.holding.create({ data: { accountId, assetId, quantity, costBasis, feesTotal: feesTotal ?? null } });
    await holding(pea.id, etf.id, '480', '36000.00', '120.00');
    await holding(av.id, fund.id, '92', '12500.00', '60.00');
    await holding(cto.id, stock.id, '40', '5800.00', '25.00');
    await holding(crypto.id, btc.id, '0.16', '5200.00');
    await holding(crypto.id, eth.id, '2.4', '4800.00');

    // --- manual balances for the cash and manual accounts (latest point) ---
    const balance = (accountId: string, amount: string) =>
      this.prisma.manualBalance.create({ data: { accountId, date: monthDate(0), balance: amount } });
    await balance(checking.id, '4200.00');
    await balance(livretA.id, '22950.00');
    await balance(ldds.id, '12000.00');
    await balance(crowd.id, '5300.00');
    await balance(scpi.id, '28000.00');

    // --- trades (lots): invested contributions sized so performance is plausible ---
    const trades: {
      userId: string; accountId: string; assetId: string; date: Date; side: string;
      quantity: string; unitPrice: string; amount: string; source: string;
    }[] = [];
    const buy = (accountId: string, assetId: string, age: number, amount: number, price: number) => {
      const qty = amount / price;
      trades.push({
        userId, accountId, assetId, date: monthDate(age), side: 'buy',
        quantity: qty.toFixed(8), unitPrice: price.toFixed(8), amount: amount.toFixed(2), source: 'demo',
      });
    };
    buy(pea.id, etf.id, 54, 12000, priceETF(54)); // initial lump
    for (let age = 0; age < 30; age++) buy(pea.id, etf.id, age, 350, priceETF(age)); // monthly DCA
    buy(av.id, fund.id, 40, 12000, priceFund(40));
    buy(cto.id, stock.id, 48, 5800, priceStock(48));
    buy(crypto.id, btc.id, 50, 3000, priceBTC(50));
    buy(crypto.id, btc.id, 38, 1500, priceBTC(38));
    buy(crypto.id, btc.id, 20, 700, priceBTC(20));
    buy(crypto.id, eth.id, 45, 2500, priceETH(45));
    buy(crypto.id, eth.id, 30, 1500, priceETH(30));
    buy(crypto.id, eth.id, 10, 800, priceETH(10));
    await this.prisma.trade.createMany({ data: trades });

    // --- checking transactions (last 18 months): salary, rent, groceries, etc. ---
    const tx: {
      accountId: string; date: Date; amount: string; label: string; categoryId: string | null; dedupHash: string;
    }[] = [];
    let n = 0;
    const line = (age: number, day: number, amount: number, label: string, category: string) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, day));
      tx.push({ accountId: checking.id, date: d, amount: amount.toFixed(2), label, categoryId: catId(category), dedupHash: `demo-${n++}` });
    };
    for (let age = 0; age < 18; age++) {
      line(age, 2, 2600, 'Virement salaire', 'Revenus');
      line(age, 5, -950, 'Loyer', 'Logement');
      line(age, 12, -450, 'Courses Carrefour', 'Alimentation');
      line(age, 18, -120, 'Restaurant', 'Loisirs');
      line(age, 20, -35, 'Abonnement streaming', 'Abonnements');
      line(age, 22, -75, 'Carburant', 'Transport');
      line(age, 24, -300, 'Virement Livret A', 'Épargne & investissement');
      if (age % 3 === 0) line(age, 15, -60, 'Pharmacie', 'Santé');
    }
    // A few distinct one-off expenses so the "biggest expenses" podium is varied.
    line(6, 8, -1500, 'Voyage', 'Loisirs');
    line(3, 14, -1200, 'Assurance auto', 'Transport');
    line(10, 9, -900, 'Électroménager', 'Autre');
    await this.prisma.transaction.createMany({ data: tx });

    // --- monthly net-worth snapshots (the evolution/performance history) ---
    const vCourant = (age: number) => Math.max(500, lerp(2800, 4200, progress(age)) + 200 * Math.sin(age));
    const vLivret = (age: number) => lerp(12000, 34950, progress(age));
    const vInvest = (age: number) => lerp(6000, 66584, progress(age));
    const vCrypto = (age: number) => lerp(400, 16240, progress(age)) * (1 + 1.1 * gauss(age, 38, 70));
    const vCrowd = (age: number) => (age > 36 ? 0 : lerp(0, 5300, (36 - age) / 36));
    const vImmo = (age: number) => (age > 48 ? 0 : lerp(0, 28000, (48 - age) / 48));
    const snapRows: { userId: string; date: Date; gross: string; liabilities: string; net: string; breakdown: object }[] = [];
    for (let age = MONTHS - 1; age >= 0; age--) {
      const byCat = {
        courant: vCourant(age).toFixed(2),
        livret: vLivret(age).toFixed(2),
        investissement: vInvest(age).toFixed(2),
        crypto: vCrypto(age).toFixed(2),
        crowdlending: vCrowd(age).toFixed(2),
        immobilier: vImmo(age).toFixed(2),
      };
      const net = Object.values(byCat).reduce((s, v) => s + Number(v), 0);
      snapRows.push({
        userId, date: monthDate(age), gross: net.toFixed(2), liabilities: '0.00', net: net.toFixed(2),
        breakdown: { byCat },
      });
    }
    await this.prisma.netWorthSnapshot.createMany({ data: snapRows });
  }
}
