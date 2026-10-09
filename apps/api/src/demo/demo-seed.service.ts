import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService, DEMO_KEY } from '../settings/settings.service';
import type { AppConfig } from '../config/configuration';
import { seedDefaultCategories, seedKeyOf } from '../categories/default-taxonomy';
import { transactionSearchText } from '@badlen/shared';
import { isDatabaseUnreachable } from '../prisma/unreachable';
import {
  buildDemoModel,
  type DemoModel,
  AV_AGE,
  BALANCE_DAY,
  CRYPTO_AGE,
  CTO_AGE,
  ETF_TER,
  FUND_TER,
  HOUSE_AGE,
  HOUSE_PURCHASE,
  LDDS_AGE,
  LDDS_DEPOSIT,
  LIVRET_A_DEPOSIT,
  LOAN_PRINCIPAL,
  LOAN_RATE,
  LOAN_TERM,
  MONTHS,
  PEA_AGE,
  PEA_MONTHLY,
  SCPI_AGE,
  SCPI_COST,
  STUDIO_AGE,
  STUDIO_PRINCIPAL,
  STUDIO_PURCHASE,
  STUDIO_RATE,
  STUDIO_TERM,
  type DemoBalanceKey,
  type PriceKey,
} from './demo-model';
import { ymd } from '../common/date-utc';

/** Months of checking-account transactions to write. */
const TX_MONTHS = 18;

/** A category of the shipped tree, by the two levels of its seed key. */
type CategoryLookup = (parent: string, child?: string) => string;

/** The accounts the steps after `seedAccounts` have to be able to name. */
interface DemoAccounts {
  /** Those whose balance is typed, keyed the way the model keys their runs. */
  typed: Record<DemoBalanceKey, string>;
  /** Which account holds each of the model's priced lines. */
  holder: Record<PriceKey, string>;
  /** The PEA, whose compte especes carries a stated balance of its own. */
  pea: string;
}

/**
 * The demonstration cushion: what a month costs this household, and how many of those
 * months it holds. Six lands in the middle band, the one the page has the most to say
 * about, and the figure is above the questionnaire's fixed expenses because a cushion
 * covers a whole month and not only what cannot be cut.
 *
 * Six times 1 800 is 10 800, under the Livret A that funds it, so the demonstration
 * shows a cushion that is met and a project that is not: the two states a reader most
 * needs to be able to tell apart at a glance.
 */
const DEMO_CUSHION_EXPENSES = 1800;
const DEMO_CUSHION_MONTHS = 6;

/**
 * Seeds a read-only demonstration account: a modest household portfolio with 16
 * years of history (checking, two savings books, PEA, life insurance, a securities
 * account, a little crypto, crowdlending, an SCPI, a home and a small rental
 * studio, each property with its own loan). The figures come from `demo-model.ts`
 * and are illustrative, not real. `ReadOnlyGuard` blocks every mutation on it.
 *
 * The data is anchored to the day it is generated and regenerated daily, so a
 * visitor always lands on a portfolio whose "last three months" really are the
 * last three months. Without that a public demo drifts: six months after the
 * deploy every recent window would be empty.
 *
 * Demo mode is a runtime setting an admin can flip, with `DEMO_SEED_ENABLED` as
 * the fallback for a fresh install. Turning it off is deliberately
 * non-destructive: the login is refused and the nightly re-anchor stops, but the
 * user and its sample data stay, so turning it back on is instant.
 */
@Injectable()
export class DemoSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoSeedService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly settings: SettingsService,
  ) {}

  /** The persisted admin setting, falling back to the env var when unset. */
  isEnabled(): Promise<boolean> {
    return this.settings.getBool(DEMO_KEY, this.config.get('DEMO_SEED_ENABLED', { infer: true }));
  }

  /**
   * Persists the admin's choice. Enabling seeds the account when it is missing
   * (slow, minutes of generated history) or re-anchors it to today when it is
   * already there (fast). Disabling only writes the setting.
   */
  async setEnabled(enabled: boolean): Promise<void> {
    await this.settings.setBool(DEMO_KEY, enabled);
    if (!enabled) return;
    const existing = await this.prisma.user.findFirst({ where: { isDemo: true } });
    if (!existing) {
      await this.createUser();
      this.logger.log('Demo account seeded on admin request (login: demo / demo)');
    } else {
      await this.refreshIfStale(existing.id);
    }
  }

  /**
   * Seeding is bookkeeping, and bookkeeping does not get to decide whether the API
   * comes up.
   *
   * `isEnabled()` reads a row, and with the database not yet accepting connections that
   * read throws out of the bootstrap hook. Left to escape, it kills the process, and a
   * self-hoster whose Postgres is a few seconds behind gets a container that restarts for
   * ever and a Prisma stack trace for an explanation. The API comes up perfectly well
   * without a database: `/api/health` says `db: down` and the web app has a stated wait
   * for exactly that. So a database that is not there is one line in the log, and the
   * seeding happens on the next start.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.seedOnBoot();
    } catch (err) {
      if (isDatabaseUnreachable(err)) {
        this.logger.warn('Database unreachable at boot: demo seeding skipped for this start');
        return;
      }
      throw err;
    }
  }

  private async seedOnBoot(): Promise<void> {
    if (!(await this.isEnabled())) return;
    const existing = await this.prisma.user.findFirst({ where: { isDemo: true } });
    try {
      if (!existing) {
        await this.createUser();
        this.logger.log('Demo account seeded (login: demo / demo)');
      } else if (this.config.get('DEMO_RESEED', { infer: true })) {
        await this.regenerate(existing.id);
        this.logger.log('Demo data regenerated');
      } else {
        await this.refreshIfStale(existing.id);
      }
    } catch (err) {
      this.logger.error('Demo seeding failed', err as Error);
    }
  }

  /**
   * Re-anchors the demo to today, once a day. The account is synthetic and
   * read-only, so regenerating it wholesale is simpler and safer than appending to
   * it, and the user row survives: its login and its password do not move.
   */
  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async refreshDaily(): Promise<void> {
    if (!(await this.isEnabled())) return;
    const demo = await this.prisma.user.findFirst({ where: { isDemo: true } });
    if (!demo) return;
    try {
      await this.refreshIfStale(demo.id);
    } catch (err) {
      this.logger.error('Demo refresh failed', err as Error);
    }
  }

  /** Regenerates only if the newest point is no longer today. */
  private async refreshIfStale(userId: string): Promise<void> {
    const newest = await this.prisma.netWorthSnapshot.findFirst({
      where: { userId },
      orderBy: { date: 'desc' },
      select: { date: true },
    });
    const today = ymd(new Date());
    if (newest && ymd(newest.date) === today) return;
    await this.regenerate(userId);
    this.logger.log('Demo data re-anchored to today');
  }

  private async regenerate(userId: string): Promise<void> {
    await this.wipeData(userId);
    await this.seedData(userId);
  }

  /**
   * Deletes the demo user's data, keeping the user itself, in FK-safe order
   * (Holding->Asset is Restrict, so children go before their assets).
   */
  private async wipeData(userId: string): Promise<void> {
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
    // The goals point at accounts by id, so they go with the accounts and come back
    // with them: a goal left behind would name accounts the regeneration just replaced.
    await p.goal.deleteMany({ where: { userId } });
  }

  private async createUser(): Promise<void> {
    const user = await this.prisma.user.create({
      data: {
        email: 'demo@badlen.app',
        username: 'demo',
        firstName: 'Bill',
        lastName: 'Yonaire',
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
          // No number of months here: the cushion goal seeded below states it, and
          // GET /profile reads it off that row for the Synthèse tile.
        },
      },
    });
    await this.seedData(user.id);
  }

  private async seedData(userId: string): Promise<void> {
    const now = new Date();
    const m = buildDemoModel(now);

    const catId = await this.seedCategories(userId);
    const assetId = await this.seedAssets(userId);
    await this.seedPrices(assetId, m);
    const accounts = await this.seedAccounts(userId, m);
    await this.seedHoldings(accounts, assetId, m);
    await this.seedManualBalances(accounts, m);
    await this.seedTrades(userId, accounts, assetId, m);
    await this.seedTransactions(accounts, catId, m, now);
    await this.seedGoals(userId, accounts, m);
    await this.seedSnapshots(userId, m);
  }

  /** The defaults a new account gets, and the way to name one of them afterwards. */
  private async seedCategories(userId: string): Promise<CategoryLookup> {
    await seedDefaultCategories(this.prisma.category, userId);
    const cats = await this.prisma.category.findMany({ where: { userId } });
    /**
     * A category by its seed key, which is a whole key and never a name: the tree has an
     * `Assurance` under the car and an `Hébergement` under travel, so a lookup by name
     * would pick whichever came back first, and it would answer nothing at all the day a
     * default label is reworded. `seedKeyOf` composes the two levels the same way the
     * seeding wrote them.
     *
     * Throws rather than answering null, because null here is an operation of the
     * demonstration filed nowhere: the screens it exists to fill would come up short and
     * nothing would say why.
     */
    const catId = (parent: string, child?: string) => {
      const key = seedKeyOf(parent, child);
      const row = cats.find((c) => c.seedKey === key);
      if (!row) throw new Error(`demo seed: no category for ${key}`);
      return row.id;
    };
    return catId;
  }

  /** The five securities the demonstration holds, keyed the way the model keys them. */
  private async seedAssets(userId: string): Promise<Record<PriceKey, string>> {
    const asset = (kind: string, name: string, extra: Record<string, unknown>) =>
      this.prisma.asset.create({ data: { userId, kind, name, ...extra } });
    // Every name, ticker and ISIN here is invented, and the ISINs are built so they stay
    // invented: `ZZ` is user-assigned in ISO 3166, so no numbering agency can ever issue
    // a code under it and none of these can turn out to name a real security. The check
    // digit is still correct, so they keep the shape a typed ISIN is held to.
    // The two funds state their ongoing charge and the three other lines state none: see
    // the rates in `demo-model.ts` for why a share and a coin are left undeclared rather
    // than at zero.
    const etf = await asset('etf', 'Mappemonde Actions UCITS ETF', {
      isin: 'ZZMAPMONDE17',
      ticker: 'MAPM.ZZ',
      ter: ETF_TER.toFixed(4),
    });
    const fund = await asset('fund', 'Fonds Multisupport Prudent', {
      isin: 'ZZPRUDENT012',
      ter: FUND_TER.toFixed(4),
    });
    const stock = await asset('stock', 'Air Solide', { isin: 'ZZAIRSOLIDE9', ticker: 'ASOL' });
    const btc = await asset('crypto', 'Bitcoin', { ticker: 'BTC', coingeckoId: 'bitcoin' });
    const eth = await asset('crypto', 'Ethereum', { ticker: 'ETH', coingeckoId: 'ethereum' });
    const assetId: Record<PriceKey, string> = {
      etf: etf.id,
      fund: fund.id,
      stock: stock.id,
      btc: btc.id,
      eth: eth.id,
    };
    return assetId;
  }

  /**
   * Monthly over the whole span, then daily over the recent window, so a one-month
   * chart has a point per day instead of a lone dot.
   */
  private async seedPrices(assetId: Record<PriceKey, string>, m: DemoModel): Promise<void> {
    // --- price history: monthly over the whole span, then daily over the recent
    // window, so a one-month chart has a point per day instead of a lone dot ---
    const priceRows: { assetId: string; date: Date; price: string }[] = [];
    for (const key of Object.keys(assetId) as PriceKey[]) {
      const oldest = key === 'btc' || key === 'eth' ? CRYPTO_AGE : MONTHS - 1;
      for (const { date, age } of m.priceDates) {
        if (age > oldest) continue;
        priceRows.push({ assetId: assetId[key], date, price: m.price[key](age).toFixed(8) });
      }
    }
    await this.prisma.priceHistory.createMany({ data: priceRows });
  }

  /** The thirteen accounts, and which of them the later steps have to name. */
  private async seedAccounts(userId: string, m: DemoModel): Promise<DemoAccounts> {
    const { monthDate } = m;
    const acc = (name: string, type: string, extra: Record<string, unknown> = {}) =>
      this.prisma.account.create({ data: { userId, name, type, ...extra } });
    // Every brand below is a parody, so the demonstration names no real company. What is
    // kept as it stands is the regulated category, Livret A, LDDS, PEA, assurance-vie,
    // SCPI, crowdlending, which is a legal kind of product and nobody's trademark:
    // renaming one would make the screens wrong rather than anonymous.
    // The bank accounts carry an IBAN and a BIC, so the Details tab of the demonstration
    // shows what the tab is for rather than two dashes. Neither can name a real bank: the
    // bank and branch codes are all zeroes, which is allotted to nobody, and the BIC
    // carries a `0` in the position SWIFT forbids one in. They still pass mod-97 and the
    // shape a write route holds a real one to. A demonstration reader sees the sheet
    // masked, exactly as a reader of their own account does.
    // Two of the thirteen accounts say what their platform charges for holding them, and
    // the eleven others say nothing, because the Frais screen draws three states and had
    // only ever been shown one. `platformFeeAnnual` on this account is the very eighteen
    // euros the `Frais de tenue de compte` operation shows leaving it, so the declaration
    // and the ledger corroborate one fact; the zero beside it is a declaration too, this
    // bank bills nothing per operation, and it is the state the page most needs to be
    // able to tell apart from silence.
    const checking = await acc('Compte courant', 'checking', {
      institution: 'Banque du Toucan',
      iban: 'FR7600000000001234567890134',
      bic: 'TOUCFR0PXXX',
      openedAt: monthDate(MONTHS - 1),
      platformFeeAnnual: '18.00',
      platformFeePerOperation: '0.00',
    });
    const livretA = await acc('Livret A', 'savings', {
      institution: 'Banque du Toucan',
      iban: 'FR7600000000001234567890231',
      bic: 'TOUCFR0PXXX',
    });
    const ldds = await acc('LDDS', 'savings', {
      institution: 'Banque du Toucan',
      iban: 'FR7600000000001234567890328',
      bic: 'TOUCFR0PXXX',
      openedAt: monthDate(LDDS_AGE),
    });
    const pea = await acc('PEA', 'pea', {
      institution: 'Parquet Direct',
      openedAt: monthDate(PEA_AGE),
    });
    const av = await acc('Assurance-vie', 'av', {
      institution: 'Sérénix',
      openedAt: monthDate(AV_AGE),
    });
    const cto = await acc('Compte-titres', 'cto', {
      institution: 'Parquet Direct',
      openedAt: monthDate(CTO_AGE),
      // Droits de garde, which a securities account really pays and which appear on no
      // operation: exactly the fee the platform card exists for. Not declared on the PEA
      // beside it, whose brokerage is already stated order by order, naming it twice
      // would have the page count one bill as two.
      platformFeeAnnual: '12.00',
    });
    const crypto = await acc('Portefeuille crypto', 'crypto_wallet', { institution: 'Grimoire' });
    const crowd = await acc('Crowdlending', 'crowdlending', {
      institution: 'Brique par Brique',
      // No IBAN: a crowdlending platform holds a wallet rather than a bank account, and
      // the sheet says so with a dash. Which is the point of drawing the row anyway.
      bic: 'BRIQFR0PXXX',
      costBasis: '5000.00',
    });
    const scpi = await acc('SCPI Pierre Tranquille', 'real_estate', {
      institution: 'Pierre Tranquille',
      costBasis: SCPI_COST.toFixed(2),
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
        purchasePrice: HOUSE_PURCHASE,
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
      institution: 'Banque du Toucan',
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
      address: '8 rue Garibaldi, Saint-Étienne',
      builtYear: 1978,
      details: {
        description: 'Studio meublé loué, proche centre et transports.',
        propertyType: 'appartement',
        purchasePrice: STUDIO_PURCHASE,
        dpe: 'D',
        agencyFees: 1700,
        notaryFees: 3600,
        worksFees: 2500,
        furnishingFees: 1500,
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
      institution: 'Banque du Toucan',
      openedAt: monthDate(STUDIO_AGE),
      loanOriginalPrincipal: STUDIO_PRINCIPAL.toFixed(2),
      loanRatePct: STUDIO_RATE.toFixed(4),
      loanTermMonths: STUDIO_TERM,
      linkedAccountId: studio.id,
    });
    return {
      typed: {
        checking: checking.id,
        livretA: livretA.id,
        ldds: ldds.id,
        crowd: crowd.id,
        scpi: scpi.id,
        house: house.id,
        mortgage: mortgage.id,
        studio: studio.id,
        studioLoan: studioMortgage.id,
      },
      holder: { etf: pea.id, fund: av.id, stock: cto.id, btc: crypto.id, eth: crypto.id },
      pea: pea.id,
    };
  }

  /** One line per security, its quantity and cost basis summed from the dated lots. */
  private async seedHoldings(
    accounts: DemoAccounts,
    assetId: Record<PriceKey, string>,
    m: DemoModel,
  ): Promise<void> {
    // `feesTotal` is left unstated on purpose. A line carrying dated orders is read off
    // those orders, so a figure in that column is ignored everywhere and shown on no
    // screen: the fees page prints "0,00 EUR paid" while the correction form prefills a
    // total nothing agrees with. The brokerage is stated on each order below, which is
    // where it is really paid.
    for (const key of Object.keys(assetId) as PriceKey[]) {
      await this.prisma.holding.create({
        data: {
          accountId: accounts.holder[key],
          assetId: assetId[key],
          quantity: m.quantity[key].toFixed(8),
          costBasis: m.costBasis[key].toFixed(2),
        },
      });
    }
  }

  /** Every balance the demonstration states by hand, on the day it was stated. */
  private async seedManualBalances(accounts: DemoAccounts, m: DemoModel): Promise<void> {
    // The PEA's compte espèces, on the day the transfer landed rather than today: a
    // stated balance on an account that also holds lines is the cash beside them, which
    // is the whole of what the Espèces card draws, and a demonstration that never showed
    // one left the card with nothing to demonstrate. The crypto wallet is a Grimoire, keys
    // in hand and no exchange behind it, and the compte-titres keeps its pocket empty:
    // between the three, a visitor meets cash stated, cash absent, and cash impossible.
    // One reading and not a run, and that is the same rule as below rather than an
    // exception to it: nothing about those espèces moves until the visitor moves them.
    await this.prisma.manualBalance.create({
      data: {
        accountId: accounts.pea,
        date: m.peaCash.date,
        balance: m.peaCash.amount.toFixed(2),
      },
    });

    /**
     * Every account valued by hand carries all the days its balance was typed on.
     *
     * One figure is not a history. An account read once has a Performance tab that says
     * "no history over this period" and a Mouvements tab that says nothing ever moved,
     * because a movement there is a step between two typed balances: seven of the nine
     * accounts below were in that state, on a portfolio the demonstration says is sixteen
     * years old. It is the seeding that was thin, not the screens, and this is where that
     * is repaired.
     *
     * Every run comes from the model, so each account's curve is the very figure the
     * stored history holds for its category on the same day, and every run ends on today's
     * figure, the one every other screen already shows, so no total moves. What each run
     * says between two days is the account's own nature: a run computed from the rate for
     * the LDDS, where the schedule knows what moved the money and says so in the two words
     * the movement list asks for; the category's own curve read every month or every
     * quarter for the eight others, where nobody knows and no step is qualified.
     */
    // `accounts.typed` is a `Record` over the model's own key type and not a list, so the
    // pairing is checked rather than remembered: a run added to the model with no account
    // named for it stops the build, which is the only place that mistake could hide.
    for (const [key, accountId] of Object.entries(accounts.typed) as [DemoBalanceKey, string][]) {
      await this.prisma.manualBalance.createMany({
        data: m.typedBalances[key].map((point) => ({
          accountId,
          date: point.date,
          balance: point.balance.toFixed(2),
          changeKind: point.changeKind,
        })),
      });
    }
  }

  /** The very lots the holdings were computed from. */
  private async seedTrades(
    userId: string,
    accounts: DemoAccounts,
    assetId: Record<PriceKey, string>,
    m: DemoModel,
  ): Promise<void> {
    const { monthDate } = m;
    await this.prisma.trade.createMany({
      data: m.lots.map((l) => ({
        userId,
        accountId: accounts.holder[l.asset],
        assetId: assetId[l.asset],
        date: monthDate(l.age),
        side: 'buy',
        quantity: l.quantity.toFixed(8),
        unitPrice: l.unitPrice.toFixed(8),
        amount: l.amount.toFixed(2),
        fee: l.fee.toFixed(2),
        source: 'demo',
      })),
    });
  }

  /** Eighteen months of the checking account, plus what comes round less often. */
  private async seedTransactions(
    accounts: DemoAccounts,
    catId: CategoryLookup,
    m: DemoModel,
    now: Date,
  ): Promise<void> {
    const tx: {
      accountId: string;
      date: Date;
      amount: string;
      label: string;
      searchText: string;
      categoryId: string | null;
      dedupHash: string;
    }[] = [];
    let n = 0;
    const line = (
      age: number,
      day: number,
      amount: number,
      label: string,
      parent: string,
      child?: string,
    ) => {
      tx.push({
        accountId: accounts.typed.checking,
        date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, day)),
        amount: amount.toFixed(2),
        label,
        // The demonstration is where the accent folding is easiest to see: half these
        // labels carry one (`Cinéma`, `Intérêts crowdlending`, `Taxe foncière`), and a
        // visitor typing `cinema` has to find them.
        searchText: transactionSearchText(label),
        categoryId: catId(parent, child),
        dedupHash: `demo-${n++}`,
      });
    };
    // Filed down to the sub-category wherever the operation names one, so the
    // demonstration exercises the two levels rather than describing them: the
    // breakdown, the budget and the donut all have to fold these back up.
    for (let age = 0; age < TX_MONTHS; age++) {
      line(age, 2, 2600, 'Virement salaire', 'revenus', 'salaire');
      line(age, 3, 480, 'Loyer studio', 'revenus-du-patrimoine', 'loyers-percus');
      // The instalments are the ones the amortization schedules actually charge.
      line(
        age,
        4,
        -Math.round(m.house.payment),
        'Prêt immobilier',
        'logement',
        'emprunt-immobilier',
      );
      line(age, 5, -Math.round(m.studio.payment), 'Prêt studio', 'logement', 'emprunt-immobilier');
      line(age, 6, -PEA_MONTHLY, 'Versement PEA', 'epargne-et-placements', 'placements-boursiers');
      line(age, 12, -420, 'Courses Hyper Cabas', 'vie-quotidienne', 'alimentation');
      line(age, 18, -95, 'Restaurant', 'loisirs-et-sorties', 'restaurants-et-bars');
      line(age, 20, -35, 'Abonnement streaming', 'numerique', 'contenus-en-ligne');
      line(age, 22, -75, 'Carburant', 'auto-et-moto', 'carburant');
      // The household's standing order, leaving the checking account. The LDDS row has a
      // counterpart on the livret's own movement list, a step of the same amount answered
      // "transfer" by the model that computed it; the Livret A row has none, because that
      // account is the buffer every lump sum of this portfolio comes out of and nobody
      // wrote down what the household did with the difference. Both are still written: the
      // LDDS one was missing once, and a hundred euros a month arrived on that livret out
      // of no account at all.
      line(
        age,
        BALANCE_DAY,
        -LIVRET_A_DEPOSIT,
        'Virement Livret A',
        'epargne-et-placements',
        'epargne-bancaire',
      );
      line(
        age,
        BALANCE_DAY,
        -LDDS_DEPOSIT,
        'Virement LDDS',
        'epargne-et-placements',
        'epargne-bancaire',
      );
      if (age % 3 === 0) line(age, 15, -60, 'Pharmacie', 'sante', 'pharmacie-et-laboratoire');
      // The bills a household with a home, a car and two children really pays every
      // month. They are here for the reader rather than for the totals: without them
      // the donut is four slices wide and a visitor learns nothing from it.
      line(age, 7, -95, 'Facture Volt de France', 'logement', 'energie');
      line(age, 8, -32, 'Forfait mobile', 'abonnements-et-telephonie', 'telephonie');
      line(age, 9, -40, 'Box internet', 'abonnements-et-telephonie', 'internet-et-television');
      line(age, 10, -26, 'Assurance habitation', 'logement', 'assurance-habitation');
      line(age, 11, -68, 'Mutuelle santé', 'sante', 'complementaire-sante');
      line(age, 13, -62, 'Abonnement transports', 'voyages-et-transports', 'transports-quotidiens');
      line(age, 16, -120, 'Cantine et périscolaire', 'education-et-famille', 'garde-d-enfants');
      line(age, 19, -32, 'Salle de sport', 'loisirs-et-sorties', 'club-et-association');
      // A withdrawal is a means of payment, not a nature of spending, so it lands
      // under `Mouvements internes` and the donut has to leave it out.
      line(age, 14, -60, 'Retrait espèces', 'mouvements-internes', 'retrait-d-especes');
      // What comes round on its own cycle rather than every month.
      if (age % 3 === 1) line(age, 21, -58, "Facture d'eau", 'logement', 'eau');
      if (age % 3 === 2)
        line(age, 23, 42, 'Remboursement mutuelle', 'remboursements', 'remboursement-de-sante');
      if (age % 3 === 0)
        line(age, 25, 38, 'Intérêts crowdlending', 'revenus-du-patrimoine', 'interets');
      if (age % 2 === 0) line(age, 26, -28, 'Cinéma', 'loisirs-et-sorties', 'sorties-culturelles');
      if (age % 2 === 1) line(age, 27, -34, 'Coiffeur', 'vie-quotidienne', 'bien-etre-et-soins');
      if (age % 6 === 2) line(age, 28, -45, 'Jeu vidéo', 'numerique', 'jeux-video');
      if (age % 6 === 5)
        line(age, 28, -95, 'Vêtements', 'vie-quotidienne', 'vetements-et-accessoires');
      if (age % 4 === 1)
        line(age, 17, -32, 'Librairie', 'vie-quotidienne', 'livres-disques-et-jouets');
      if (age % 4 === 3)
        line(age, 17, -55, 'Jardinerie', 'vie-quotidienne', 'bricolage-et-jardinage');
    }
    line(6, 8, -900, 'Voyage', 'voyages-et-transports', 'agence-de-voyages');
    line(3, 14, -640, 'Assurance auto', 'auto-et-moto', 'assurance');
    line(10, 9, -520, 'Électroménager', 'vie-quotidienne', 'mobilier-et-electromenager');
    // The once-a-year and once-in-a-while operations, the ones that give the
    // breakdown a shape a flat monthly average never shows.
    line(4, 15, -1180, 'Taxe foncière', 'impots-et-taxes', 'taxe-fonciere');
    line(16, 15, -1150, 'Taxe foncière', 'impots-et-taxes', 'taxe-fonciere');
    line(8, 11, -850, 'Travaux salle de bain', 'logement', 'travaux-et-entretien');
    line(13, 29, -290, 'Révision voiture', 'auto-et-moto', 'entretien-et-reparation');
    line(14, 29, -90, 'Amende stationnement', 'auto-et-moto', 'contraventions');
    line(15, 29, -520, 'Ordinateur portable', 'vie-quotidienne', 'electronique-et-informatique');
    line(7, 29, -180, 'Cadeaux famille', 'cadeaux-et-solidarite', 'cadeaux');
    line(2, 29, -60, 'Don association', 'cadeaux-et-solidarite', 'dons');
    line(
      11,
      29,
      -18,
      'Frais de tenue de compte',
      'services-financiers-et-professionnels',
      'frais-bancaires',
    );
    // The one parent the tree gives no children, so it is filed on the parent itself.
    line(9, 29, -120, 'Déplacement professionnel', 'frais-professionnels');
    line(1, 28, 900, 'Prime annuelle', 'revenus', 'primes-et-bonus');
    line(5, 29, 180, 'Note de frais', 'remboursements', 'remboursement-de-frais');
    await this.prisma.transaction.createMany({ data: tx });
  }

  /**
   * A funded cushion and seven projects: every label a goal row can wear, on a plan a
   * household earning what this one earns could really hold.
   *
   * The page draws two things about a project and the demonstration has to show both.
   * Its **standing** is where the goal is in its own life: reached, past its date,
   * undated, or still running. Its **trajectory** is the subtraction between the rhythm
   * the reader stated and the date they set, which only exists while the goal is still
   * running: on time, a thin margin (`close`), or landing after the date. `none` below is
   * the goal that states no rhythm, and so is not projected at all. The trajectory speaks
   * in place of the standing wherever there is one, so the two families compose into
   * exactly seven labels a row can show, and there is one goal here for each.
   *
   * | goal                       | from    | held  | target | set    | months | /month | shows   |
   * |----------------------------|---------|-------|--------|--------|--------|--------|---------|
   * | Préparer des vacances      | -       | 0     | 3 000  | 2 ago  | 10     | -      | none    |
   * | Remplacer le canapé        | -       | 0     | 1 500  | 1 ago  | 24     | 100    | on time |
   * | Rénover les fenêtres       | crowd   | 5 300 | 12 000 | this   | 60     | 120    | close   |
   * | Sécuriser un apport        | LDDS    | 6 000 | 10 000 | 12 ago | 48     | 100    | behind  |
   * | Acheter un vélo électrique | courant | 2 500 | 2 200  | 6 ago  | 12     | -      | reached |
   * | Changer la voiture         | -       | 0     | 6 000  | 36 ago | 24     | -      | overdue |
   * | Remplacer le lave-linge    | -       | 0     | 700    | 1 ago  | -      | 40     | undated |
   *
   * **A passed date survives the nightly re-anchor**, which is the one thing this screen
   * could not show without thinking about it: a goal stores a horizon in months, not a
   * date, so the date it falls due is read off the day it was created. Both ends move
   * together here. `monthDate` counts back from the anchor the whole demonstration is
   * rebuilt against, so `Changer la voiture` is created thirty-six months before today
   * and falls due twenty-four months after that: twelve months behind, this morning and
   * every morning after it. Nothing is back-dated by hand and no field is diverted, which
   * is why the row cannot heal itself overnight.
   *
   * **`Surfinancé` is already on this screen and is not one of the seven.** It is
   * `funding.state`, what the linked accounts hold against the target, and the cushion
   * card is the only thing on the page that writes it down: twelve thousand euros of
   * Livret A against a ten thousand eight hundred euro target. A project row draws its
   * standing and its trajectory and never its funding state, so a project holding more
   * than its target and one landing exactly on it read the same - `Acheter un vélo
   * électrique` holds two thousand five hundred against two thousand two hundred and says
   * `Objectif atteint`. Seeding a second over-funded project would have added a row and
   * no state, at the price of an account the model does not have to spare.
   *
   * **Which account funds which goal** is the constraint everything else bends around: an
   * account funds at most one goal, so the demonstration cannot show the same euros
   * twice. The cushion holds the Livret A, which leaves the checking account, the LDDS
   * and the crowdlending wallet, and that is three goals with a bar worth reading out of
   * seven. The four others name no account on purpose rather than for want of one: a plan
   * the reader has made and not yet decided where to keep is an ordinary goal, and the
   * row that says "Aucun compte lié" beside a 0 % bar is one a visitor should meet. The
   * two added for a passed date and a missing one name none either, and they could not:
   * the four accounts the model types a balance on are spoken for, and a fifth would be a
   * balance run invented to carry a label rather than to be part of the portfolio.
   *
   * No goal is funded by an account whose value is a priced line. The three it uses are
   * all read off a typed balance the model lands exactly on today's figure, so each state
   * above is the same state tomorrow; a goal funded by the PEA would change band whenever
   * the market the model draws moved under it.
   *
   * **The rhythms add up to 360 € a month.** This household takes in 3 080 € and its
   * operations spend all of it and 85 € more on an average month of the eighteen the
   * ledger holds, so what it can really put aside is the 550 € of standing orders already
   * leaving for the two livrets and the PEA, less that overspend: 465 €. A demonstration
   * declaring a thousand euros a month of contributions would be contradicted by its own
   * operations, and `demo-seed.test.ts` computes that ceiling off them rather than
   * trusting this paragraph.
   *
   * **Each goal is dated before today**, as a plan made at some point rather than seven
   * plans made this morning, which is also what makes the trajectory worth computing: a
   * goal set a year ago with a four-year horizon has three years left, and the months
   * still ahead of it are what its rhythm has to land inside.
   */
  private async seedGoals(userId: string, accounts: DemoAccounts, m: DemoModel): Promise<void> {
    const { monthDate } = m;
    await this.prisma.goal.createMany({
      data: [
        {
          userId,
          kind: 'cushion',
          name: 'cushion',
          targetAmount: (DEMO_CUSHION_EXPENSES * DEMO_CUSHION_MONTHS).toFixed(2),
          monthlyExpenses: DEMO_CUSHION_EXPENSES.toFixed(2),
          monthsCovered: DEMO_CUSHION_MONTHS,
          accountIds: [accounts.typed.livretA],
        },
        {
          userId,
          kind: 'project',
          name: 'Préparer des vacances',
          icon: 'Umbrella',
          targetAmount: '3000.00',
          horizonMonths: 10,
          accountIds: [],
          createdAt: monthDate(2),
        },
        {
          // Nothing set aside yet and fifteen months of contributions to cover it, inside
          // the twenty-three still ahead: the comfortable state, where the row says the
          // plan holds and asks for nothing.
          userId,
          kind: 'project',
          name: 'Remplacer le canapé',
          icon: 'ShoppingCart',
          targetAmount: '1500.00',
          horizonMonths: 24,
          contributionAmount: '100.00',
          contributionFrequency: 'month',
          accountIds: [],
          createdAt: monthDate(1),
        },
        {
          // 6 700 € left at 120 € a month is fifty-six months, against the sixty the
          // reader asked for: it lands, with four months to spare on a five-year plan,
          // which is inside the last tenth of it and is the whole of what "thin" means.
          userId,
          kind: 'project',
          name: 'Rénover les fenêtres',
          icon: 'Wrench',
          targetAmount: '12000.00',
          horizonMonths: 60,
          contributionAmount: '120.00',
          contributionFrequency: 'month',
          accountIds: [accounts.typed.crowd],
          createdAt: monthDate(0),
        },
        {
          // 4 000 € left at 100 € a month is forty months, against the thirty-six still
          // ahead of a four-year plan made a year ago: four months past the date, which
          // is a measured gap and not a plan that was never arithmetically possible.
          userId,
          kind: 'project',
          name: 'Sécuriser un apport',
          icon: 'House',
          targetAmount: '10000.00',
          horizonMonths: 48,
          contributionAmount: '100.00',
          contributionFrequency: 'month',
          accountIds: [accounts.typed.ldds],
          createdAt: monthDate(12),
        },
        {
          // The one goal whose money is already there, which is why it names the checking
          // account: a purchase waiting to be made rather than an envelope being filled.
          // It states no rhythm, and needs none, having nothing left to cover.
          userId,
          kind: 'project',
          name: 'Acheter un vélo électrique',
          icon: 'Bike',
          targetAmount: '2200.00',
          horizonMonths: 12,
          accountIds: [accounts.typed.checking],
          createdAt: monthDate(6),
        },
        {
          // Three years ago, with two years to do it in, and nothing ever put aside: the
          // date went by a year back and the row says so rather than quietly projecting
          // past it. It states no rhythm on purpose, and that is the whole of its
          // honesty - a goal declaring 50 € a month for three years and holding zero
          // would be a row contradicting its own arithmetic in front of the reader,
          // since no account is left to have received those euros.
          userId,
          kind: 'project',
          name: 'Changer la voiture',
          icon: 'Car',
          targetAmount: '6000.00',
          horizonMonths: 24,
          accountIds: [],
          createdAt: monthDate(36),
        },
        {
          // The goal with no date at all, which is an ordinary thing to have and which
          // nothing here showed: an appliance replaced when it gives up rather than on a
          // month chosen in advance. A rhythm without a date still projects, so the row
          // carries the one sentence a horizon would have made redundant - at 40 € a
          // month this lands in eighteen - and wears `Sans échéance` instead of a
          // trajectory, since there is no second term to subtract from.
          userId,
          kind: 'project',
          name: 'Remplacer le lave-linge',
          icon: 'PiggyBank',
          targetAmount: '700.00',
          horizonMonths: null,
          contributionAmount: '40.00',
          contributionFrequency: 'month',
          accountIds: [],
          createdAt: monthDate(1),
        },
      ],
    });
  }

  /** The stored net-worth history, one point a month. */
  private async seedSnapshots(userId: string, m: DemoModel): Promise<void> {
    await this.prisma.netWorthSnapshot.createMany({
      data: m.snapshots.map((s) => ({
        userId,
        date: s.date,
        gross: s.gross.toFixed(2),
        liabilities: s.liabilities.toFixed(2),
        net: s.net.toFixed(2),
        breakdown: {
          byCat: Object.fromEntries(Object.entries(s.byCat).map(([k, v]) => [k, v.toFixed(2)])),
        },
      })),
    });
  }
}
