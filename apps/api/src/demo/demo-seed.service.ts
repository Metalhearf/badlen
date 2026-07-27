import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import type { AppConfig } from '../config/configuration';

// Months of history to synthesize (16 years, from ~2010). Anchored to the deploy
// date so the demo always looks current, whatever day it is spun up.
const MONTHS = 192;
// Timeline anchors, in months-ago from now.
const HOUSE_AGE = 132; // property bought ~2015
const SCPI_AGE = 48; // SCPI started ~2022
const PEA_AGE = 120; // PEA opened ~2016
const AV_AGE = 84; // life insurance ~2019
const CTO_AGE = 96; // securities account ~2018
const CRYPTO_AGE = 108; // first crypto ~2017
const CROWD_AGE = 48; // crowdlending ~2022
// Mortgage terms (main residence). Sized (with the studio loan) so the combined
// monthly payments stay under the 35% HCSF debt-ratio ceiling on the demo salary.
const LOAN_PRINCIPAL = 150000;
const LOAN_RATE = 2.4; // annual %
const LOAN_TERM = 240; // months (20 years)
// Rental studio, financed by its own smaller loan, to show multiple properties.
const STUDIO_AGE = 60; // bought ~2021
const STUDIO_PRINCIPAL = 40000;
const STUDIO_RATE = 1.9;
const STUDIO_TERM = 240;

/**
 * Seeds a read-only demonstration account with a realistic multi-asset portfolio
 * and 16 years of history: checking, two savings books, PEA, life insurance, a
 * securities account, crypto, crowdlending, an SCPI and a house financed by a
 * mortgage. Frozen sample data, blocked from mutation by ReadOnlyGuard. Runs once
 * on boot when DEMO_SEED_ENABLED is set, and is a no-op if a demo user already
 * exists. Numbers are illustrative, not real.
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
    if (existing) {
      if (!this.config.get('DEMO_RESEED', { infer: true })) return;
      await this.reset(existing.id);
      this.logger.log('Demo account wiped for reseed');
    }
    try {
      await this.seed();
      this.logger.log('Demo account seeded (login: demo / demo)');
    } catch (err) {
      this.logger.error('Demo seeding failed', err as Error);
    }
  }

  /** Deletes the demo user and all its data in FK-safe order (Holding->Asset is
   * Restrict, so children go before their assets). Dev-only, gated by DEMO_RESEED. */
  private async reset(userId: string): Promise<void> {
    const p = this.prisma;
    const inUser = { account: { userId } };
    await p.netWorthSnapshot.deleteMany({ where: { userId } });
    await p.trade.deleteMany({ where: { userId } });
    await p.transaction.deleteMany({ where: inUser });
    await p.manualBalance.deleteMany({ where: inUser });
    await p.holding.deleteMany({ where: inUser });
    await p.priceHistory.deleteMany({ where: { asset: { userId } } });
    await p.categoryRule.deleteMany({ where: { userId } });
    await p.account.deleteMany({ where: { userId } });
    await p.asset.deleteMany({ where: { userId } });
    await p.category.deleteMany({ where: { userId } });
    await p.user.delete({ where: { id: userId } });
  }

  private async seed(): Promise<void> {
    const now = new Date();
    const monthDate = (age: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, 1));

    // --- calendar helper: turn months-ago into a fractional calendar year ---
    const nowMonths = now.getUTCFullYear() * 12 + now.getUTCMonth();
    const yearFrac = (age: number) => (nowMonths - age) / 12;

    // --- price and value models, anchored so age 0 equals today's holdings ---
    const progress = (age: number) => (MONTHS - 1 - age) / (MONTHS - 1); // 0 oldest .. 1 today
    const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
    const clamp01 = (p: number) => Math.max(0, Math.min(1, p));

    // Deterministic factor built from calendar "events": each [center, amp, width]
    // adds a Gaussian bump (amp < 0 = drawdown) onto 1. Recent years land near 1, so
    // today's values stay anchored while the past gains realistic ups and downs.
    const bump = (y: number, c: number, w: number) => Math.exp(-((y - c) ** 2) / w);
    const factor = (age: number, events: [number, number, number][], floor: number) =>
      Math.max(floor, 1 + events.reduce((s, [c, a, w]) => s + a * bump(yearFrac(age), c, w), 0));
    // Broad equities: 2011 wobble, 2015 dip, 2018 correction, 2020 COVID crash, 2022 bear.
    const MARKET: [number, number, number][] = [
      [2011.7, -0.15, 0.15], [2015.8, -0.1, 0.12], [2018.95, -0.13, 0.1],
      [2020.22, -0.32, 0.05], [2022.55, -0.22, 0.3],
    ];
    const mkt = (age: number) => factor(age, MARKET, 0.45) * (1 + 0.015 * Math.sin(age * 1.7));
    // Crypto cycles: 2017 mania then 2018 crash, 2021 double top then 2022 winter, 2024 rebound.
    const CRYPTO: [number, number, number][] = [
      [2017.95, 1.9, 0.05], [2018.95, -0.6, 0.25], [2021.35, 1.3, 0.05],
      [2021.9, 1.9, 0.04], [2022.9, -0.5, 0.5], [2024.2, 0.7, 0.1],
    ];
    const cyc = (age: number) => factor(age, CRYPTO, 0.2);

    const priceETF = (age: number) => lerp(40, 95, progress(age)) * mkt(age);
    const priceFund = (age: number) => lerp(110, 152, progress(age)) * (0.4 + 0.6 * mkt(age)); // prudent: dampened
    const priceStock = (age: number) => lerp(90, 175, progress(age)) * mkt(age);
    const priceBTC = (age: number) => lerp(2500, 58000, progress(age)) * cyc(age);
    const priceETH = (age: number) => lerp(120, 2900, progress(age)) * cyc(age);
    const priceLTC = (age: number) => lerp(20, 90, progress(age)) * cyc(age);

    // Amortization schedule builder: outstanding balance after each paid month.
    const buildLoan = (principal: number, ratePct: number, term: number) => {
      const r = ratePct / 100 / 12;
      const payment = r > 0 ? (principal * r) / (1 - Math.pow(1 + r, -term)) : principal / term;
      const bal: number[] = [principal];
      for (let m = 1, b = principal; m <= term; m++) {
        b = Math.max(0, b - (payment - b * r));
        bal.push(b);
      }
      return (paid: number) => bal[Math.min(Math.max(0, paid), term)]!;
    };
    const homeLoan = buildLoan(LOAN_PRINCIPAL, LOAN_RATE, LOAN_TERM);
    const studioLoan = buildLoan(STUDIO_PRINCIPAL, STUDIO_RATE, STUDIO_TERM);
    const loanRemaining = (age: number) => (age > HOUSE_AGE ? 0 : homeLoan(HOUSE_AGE - age));
    const houseValue = (age: number) => (age > HOUSE_AGE ? 0 : lerp(240000, 300000, clamp01((HOUSE_AGE - age) / HOUSE_AGE)));
    const studioRemaining = (age: number) => (age > STUDIO_AGE ? 0 : studioLoan(STUDIO_AGE - age));
    const studioValue = (age: number) => (age > STUDIO_AGE ? 0 : lerp(118000, 132000, clamp01((STUDIO_AGE - age) / STUDIO_AGE)));
    const remainingToday = homeLoan(HOUSE_AGE);
    const studioRemainingToday = studioLoan(STUDIO_AGE);

    const user = await this.prisma.user.create({
      data: {
        email: 'demo@badlen.app',
        username: 'demo',
        firstName: 'John',
        lastName: 'Doe',
        passwordHash: await argon2.hash('demo', { type: argon2.argon2id }),
        isDemo: true,
        investorProfile: {
          birthDate: '1988-06-15',
          pro: 'cdi',
          owner: true,
          dependents: 2,
          salary: 3200,
          fixedExpenses: 1400,
          taxRate: 9,
        },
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
    // Amsterdam listing so the keyless composition lookup resolves (live, cached).
    const etf = await asset('etf', 'iShares Core MSCI World UCITS ETF', { isin: 'IE00B4L5Y983', ticker: 'IWDA.AS' });
    const fund = await asset('fund', 'Fonds Multisupport Prudent', { isin: 'FR0010135103' });
    const stock = await asset('stock', 'Air Liquide', { isin: 'FR0000120073', ticker: 'AI' });
    const btc = await asset('crypto', 'Bitcoin', { ticker: 'BTC', coingeckoId: 'bitcoin' });
    const eth = await asset('crypto', 'Ethereum', { ticker: 'ETH', coingeckoId: 'ethereum' });
    const ltc = await asset('crypto', 'Litecoin', { ticker: 'LTC', coingeckoId: 'litecoin' });

    // --- price history (monthly per asset); crypto only from its first year ---
    const priceRows: { assetId: string; date: Date; price: string }[] = [];
    const pushPrices = (assetId: string, fn: (age: number) => number, fromAge = MONTHS - 1) => {
      for (let age = fromAge; age >= 0; age--) priceRows.push({ assetId, date: monthDate(age), price: fn(age).toFixed(8) });
    };
    pushPrices(etf.id, priceETF);
    pushPrices(fund.id, priceFund);
    pushPrices(stock.id, priceStock);
    pushPrices(btc.id, priceBTC, CRYPTO_AGE);
    pushPrices(eth.id, priceETH, CRYPTO_AGE);
    pushPrices(ltc.id, priceLTC, CRYPTO_AGE);
    await this.prisma.priceHistory.createMany({ data: priceRows });

    // --- invested lots (PEA/AV/CTO): the single source of truth for the invested
    // portfolio. Holdings, the snapshot invested-value curve and the Trade rows all
    // derive from this schedule, so contributions and value stay consistent (each
    // buy raises value by exactly its amount that month) and TRI/TTWR/Sharpe are
    // well defined instead of degenerate.
    const investedLots: { assetId: string; price: (a: number) => number; age: number; amount: number }[] = [
      { assetId: etf.id, price: priceETF, age: PEA_AGE, amount: 12000 }, // PEA opening lump
      ...Array.from({ length: 60 }, (_, a) => ({ assetId: etf.id, price: priceETF, age: a, amount: 350 })), // monthly DCA
      { assetId: fund.id, price: priceFund, age: AV_AGE, amount: 12000 }, // life-insurance deposit
      { assetId: stock.id, price: priceStock, age: CTO_AGE, amount: 5800 }, // securities account
    ];
    // Shares of an asset accumulated by month `age` (a buy persists from its month to today).
    const sharesAt = (assetId: string, age: number) =>
      investedLots
        .filter((l) => l.assetId === assetId && l.age >= age)
        .reduce((s, l) => s + l.amount / l.price(l.age), 0);
    const investedCost = (assetId: string) =>
      investedLots.filter((l) => l.assetId === assetId).reduce((s, l) => s + l.amount, 0);
    const investedValueAt = (age: number) =>
      sharesAt(etf.id, age) * priceETF(age) +
      sharesAt(fund.id, age) * priceFund(age) +
      sharesAt(stock.id, age) * priceStock(age);

    // --- accounts ---
    const acc = (name: string, type: string, extra: Record<string, unknown> = {}) =>
      this.prisma.account.create({ data: { userId, name, type, ...extra } });
    const checking = await acc('Compte courant', 'checking', { institution: 'BoursoBank', openedAt: monthDate(MONTHS - 1) });
    const livretA = await acc('Livret A', 'savings', { institution: 'BoursoBank' });
    const ldds = await acc('LDDS', 'savings', { institution: 'BoursoBank' });
    const pea = await acc('PEA', 'pea', { institution: 'Bourse Direct', openedAt: monthDate(PEA_AGE) });
    const av = await acc('Assurance-vie', 'av', { institution: 'Linxea', openedAt: monthDate(AV_AGE) });
    const cto = await acc('Compte-titres', 'cto', { institution: 'Bourse Direct', openedAt: monthDate(CTO_AGE) });
    const crypto = await acc('Portefeuille crypto', 'crypto_wallet', { institution: 'Ledger' });
    const crowd = await acc('Crowdlending', 'crowdlending', { institution: 'La Première Brique', costBasis: '5000.00' });
    const scpi = await acc('SCPI Corum', 'real_estate', {
      institution: 'Corum',
      costBasis: '25000.00',
      openedAt: monthDate(SCPI_AGE),
      realEstateKind: 'scpi',
    });
    const house = await acc('Résidence principale', 'real_estate', {
      institution: null,
      openedAt: monthDate(HOUSE_AGE),
      realEstateKind: 'residence_principale',
      areaSqm: 95,
      address: '12 rue des Lilas, Lyon',
      builtYear: 2008,
      details: {
        description: 'Maison familiale avec jardin, quartier calme.',
        propertyType: 'maison',
        purchasePrice: 240000,
        dpe: 'C',
        agencyFees: 7200,
        notaryFees: 18000,
        worksFees: 15000,
        buildingFloors: 2,
        rooms: 5,
        bathrooms: 2,
        garages: 1,
        gardenSqm: 200,
        elevator: false,
        isNew: false,
        furnished: false,
        amenities: {
          kitchen: { quality: 'milieu', condition: 'bien_entretenu' },
          bathroom: { quality: 'milieu', condition: 'bien_entretenu' },
          flooring: { quality: 'haut', condition: 'neuf_renove' },
          windows: { quality: 'haut', condition: 'neuf_renove' },
          general: { quality: 'milieu', condition: 'bien_entretenu' },
        },
      },
    });
    const mortgage = await acc('Prêt immobilier', 'loan', {
      institution: 'BoursoBank',
      openedAt: monthDate(HOUSE_AGE),
      loanOriginalPrincipal: LOAN_PRINCIPAL.toFixed(2),
      loanRatePct: LOAN_RATE.toFixed(4),
      loanTermMonths: LOAN_TERM,
      linkedAccountId: house.id,
    });
    const studio = await acc('Studio locatif', 'real_estate', {
      institution: null,
      openedAt: monthDate(STUDIO_AGE),
      realEstateKind: 'locatif',
      areaSqm: 24,
      address: '8 rue Garibaldi, Lyon',
      builtYear: 1978,
      details: {
        description: 'Studio meublé loué, proche centre et transports.',
        propertyType: 'appartement',
        purchasePrice: 118000,
        dpe: 'D',
        agencyFees: 4000,
        notaryFees: 9000,
        worksFees: 5000,
        furnishingFees: 3000,
        floor: 2,
        buildingFloors: 5,
        rooms: 1,
        bathrooms: 1,
        parkingSpots: 0,
        balconySqm: 6,
        elevator: true,
        isNew: false,
        furnished: true,
        amenities: {
          kitchen: { quality: 'entree', condition: 'bien_entretenu' },
          bathroom: { quality: 'milieu', condition: 'bien_entretenu' },
          flooring: { quality: 'milieu', condition: 'bien_entretenu' },
          windows: { quality: 'milieu', condition: 'bien_entretenu' },
          general: { quality: 'milieu', condition: 'bien_entretenu' },
        },
      },
    });
    const studioMortgage = await acc('Prêt studio', 'loan', {
      institution: 'BoursoBank',
      openedAt: monthDate(STUDIO_AGE),
      loanOriginalPrincipal: STUDIO_PRINCIPAL.toFixed(2),
      loanRatePct: STUDIO_RATE.toFixed(4),
      loanTermMonths: STUDIO_TERM,
      linkedAccountId: studio.id,
    });

    // --- holdings (drive current valuation via latest price) ---
    const holding = (accountId: string, assetId: string, quantity: string, costBasis: string, feesTotal?: string) =>
      this.prisma.holding.create({ data: { accountId, assetId, quantity, costBasis, feesTotal: feesTotal ?? null } });
    await holding(pea.id, etf.id, sharesAt(etf.id, 0).toFixed(8), investedCost(etf.id).toFixed(2), '120.00');
    await holding(av.id, fund.id, sharesAt(fund.id, 0).toFixed(8), investedCost(fund.id).toFixed(2), '60.00');
    await holding(cto.id, stock.id, sharesAt(stock.id, 0).toFixed(8), investedCost(stock.id).toFixed(2), '25.00');
    await holding(crypto.id, btc.id, '0.16', '5200.00');
    await holding(crypto.id, eth.id, '2.4', '4800.00');
    await holding(crypto.id, ltc.id, '3', '160.00');

    // --- manual balances (latest point) ---
    const balance = (accountId: string, amount: string) =>
      this.prisma.manualBalance.create({ data: { accountId, date: monthDate(0), balance: amount } });
    await balance(checking.id, '4200.00');
    await balance(livretA.id, '22950.00');
    await balance(ldds.id, '12000.00');
    await balance(crowd.id, '5300.00');
    await balance(scpi.id, '28000.00');
    await balance(house.id, '300000.00');
    await balance(mortgage.id, remainingToday.toFixed(2));
    await balance(studio.id, studioValue(0).toFixed(2));
    await balance(studioMortgage.id, studioRemainingToday.toFixed(2));

    // --- trades (lots): invested contributions sized so performance is plausible ---
    const trades: {
      userId: string; accountId: string; assetId: string; date: Date; side: string;
      quantity: string; unitPrice: string; amount: string; source: string;
    }[] = [];
    const buy = (accountId: string, assetId: string, age: number, amount: number, price: number) => {
      trades.push({
        userId, accountId, assetId, date: monthDate(age), side: 'buy',
        quantity: (amount / price).toFixed(8), unitPrice: price.toFixed(8), amount: amount.toFixed(2), source: 'demo',
      });
    };
    const acctFor = (assetId: string) => (assetId === etf.id ? pea.id : assetId === fund.id ? av.id : cto.id);
    for (const l of investedLots) buy(acctFor(l.assetId), l.assetId, l.age, l.amount, l.price(l.age));
    buy(crypto.id, btc.id, 100, 3000, priceBTC(100));
    buy(crypto.id, btc.id, 60, 1500, priceBTC(60));
    buy(crypto.id, btc.id, 30, 700, priceBTC(30));
    buy(crypto.id, eth.id, 95, 2500, priceETH(95));
    buy(crypto.id, eth.id, 55, 1500, priceETH(55));
    buy(crypto.id, eth.id, 25, 800, priceETH(25));
    // An alt bought in 2017 (Litecoin), held since.
    buy(crypto.id, ltc.id, 108, 90, priceLTC(108));
    buy(crypto.id, ltc.id, 104, 70, priceLTC(104));
    await this.prisma.trade.createMany({ data: trades });

    // --- checking transactions (last 18 months) ---
    const tx: { accountId: string; date: Date; amount: string; label: string; categoryId: string | null; dedupHash: string }[] = [];
    let nTx = 0;
    const line = (age: number, day: number, amount: number, label: string, category: string) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, day));
      tx.push({ accountId: checking.id, date: d, amount: amount.toFixed(2), label, categoryId: catId(category), dedupHash: `demo-${nTx++}` });
    };
    for (let age = 0; age < 18; age++) {
      line(age, 2, 2600, 'Virement salaire', 'Revenus');
      line(age, 4, -1050, 'Prêt immobilier', 'Logement');
      line(age, 12, -450, 'Courses Carrefour', 'Alimentation');
      line(age, 18, -120, 'Restaurant', 'Loisirs');
      line(age, 20, -35, 'Abonnement streaming', 'Abonnements');
      line(age, 22, -75, 'Carburant', 'Transport');
      line(age, 24, -300, 'Virement Livret A', 'Épargne & investissement');
      if (age % 3 === 0) line(age, 15, -60, 'Pharmacie', 'Santé');
    }
    line(6, 8, -1500, 'Voyage', 'Loisirs');
    line(3, 14, -1200, 'Assurance auto', 'Transport');
    line(10, 9, -900, 'Électroménager', 'Autre');
    await this.prisma.transaction.createMany({ data: tx });

    // --- monthly net-worth snapshots (the evolution/performance history) ---
    // Real estate is carried as EQUITY (value minus the mortgage) so the stacked
    // evolution and the net line stay coherent.
    // Checking wobbles month to month around a rising baseline.
    const vCourant = (age: number) =>
      Math.max(400, lerp(1500, 4200, progress(age)) + 700 * Math.sin(age * 0.9) + 400 * Math.sin(age * 2.3));
    // Savings mostly climb but dip on the odd withdrawal (car in 2019, works in 2023).
    const vLivret = (age: number) =>
      Math.max(
        1500,
        lerp(3000, 34950, progress(age)) -
          4000 * bump(yearFrac(age), 2019.5, 0.05) -
          3000 * bump(yearFrac(age), 2023.2, 0.05),
      );
    // Invested capital: accumulated lot shares priced each month (see investedLots).
    // Consistent with the contribution flows, so the performance metrics are exact.
    const vInvest = (age: number) => investedValueAt(age);
    // Today's holdings: BTC 0.16 + ETH 2.4 + LTC 3, valued at the age-0 prices.
    const vCrypto = (age: number) =>
      age > CRYPTO_AGE ? 0 : lerp(0, 16510, clamp01((CRYPTO_AGE - age) / CRYPTO_AGE)) * cyc(age);
    const vCrowd = (age: number) => (age > CROWD_AGE ? 0 : lerp(0, 5300, clamp01((CROWD_AGE - age) / CROWD_AGE)));
    const vScpi = (age: number) => (age > SCPI_AGE ? 0 : lerp(0, 28000, clamp01((SCPI_AGE - age) / SCPI_AGE)));
    const vHomeEquity = (age: number) => (age > HOUSE_AGE ? 0 : houseValue(age) - loanRemaining(age));
    const vStudioEquity = (age: number) => (age > STUDIO_AGE ? 0 : studioValue(age) - studioRemaining(age));
    const snapRows: { userId: string; date: Date; gross: string; liabilities: string; net: string; breakdown: object }[] = [];
    for (let age = MONTHS - 1; age >= 0; age--) {
      const byCat = {
        courant: vCourant(age).toFixed(2),
        livret: vLivret(age).toFixed(2),
        investissement: vInvest(age).toFixed(2),
        crypto: vCrypto(age).toFixed(2),
        crowdlending: vCrowd(age).toFixed(2),
        immobilier: (vScpi(age) + vHomeEquity(age) + vStudioEquity(age)).toFixed(2),
      };
      const net = Object.values(byCat).reduce((s, v) => s + Number(v), 0);
      snapRows.push({ userId, date: monthDate(age), gross: net.toFixed(2), liabilities: '0.00', net: net.toFixed(2), breakdown: { byCat } });
    }
    await this.prisma.netWorthSnapshot.createMany({ data: snapRows });
  }
}
