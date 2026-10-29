import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService, DEMO_KEY } from '../settings/settings.service';
import type { AppConfig } from '../config/configuration';
import { seedDefaultCategories, seedKeyOf } from '../categories/default-taxonomy';
import { LOCALES, transactionSearchText, type Locale } from '@badlen/shared';
import { isDatabaseUnreachable } from '../prisma/unreachable';
import {
  buildDemoModel,
  type DemoModel,
  AV_AGE,
  BIRTH_AGE,
  CROWD_AGE,
  CRYPTO_AGE,
  CTO_AGE,
  ETF_TER,
  FUND_TER,
  HOUSE_AGE,
  HOUSE_PURCHASE,
  LDDS_AGE,
  LOAN_PRINCIPAL,
  LOAN_RATE,
  LOAN_TERM,
  MONTHS,
  PEA_AGE,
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
import { demoTransactions, type DemoLabel } from './demo-transactions';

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

const DEMO_EMAIL = 'demo@badlen.fr';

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

  /**
   * The language the demonstration is written in, decided once for the life of the
   * account the way a reader's own is: every name this service writes -- categories,
   * accounts, operations, goals -- is read out of a record in this language, and nothing
   * retranslates one afterwards. `DEMO_SEED_LOCALE` is what the English showcase is
   * photographed against; the public demonstration leaves it at French.
   */
  private readonly locale: Locale;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly settings: SettingsService,
  ) {
    const locale = this.config.get('DEMO_SEED_LOCALE', { infer: true });
    // Refused here because it is read nowhere else: an unknown value travels as far as
    // `name: undefined` in a Prisma write 300 lines away, which names neither the
    // variable nor the language it was asked for.
    if (!LOCALES.includes(locale)) {
      throw new Error(
        `demo seed: DEMO_SEED_LOCALE is ${String(locale)}, not one of ${LOCALES.join(', ')}`,
      );
    }
    this.locale = locale;
  }

  /** One of a demonstration name's two halves, in the language this account was seeded in. */
  private say(name: DemoLabel): string {
    return name[this.locale];
  }

  /** The persisted admin setting, falling back to the env var when unset. */
  isEnabled(): Promise<boolean> {
    return this.settings.getBool(DEMO_KEY, this.config.get('DEMO_SEED_ENABLED', { infer: true }));
  }

  /**
   * Persists the admin's choice. Enabling seeds the account when it is missing
   * (slow, minutes of generated history) or re-anchors it to today when it is
   * already there (fast). Disabling keeps the account and ends its sessions.
   */
  async setEnabled(enabled: boolean): Promise<void> {
    await this.settings.setBool(DEMO_KEY, enabled);
    if (!enabled) return this.endSessions();
    const existing = await this.prisma.user.findFirst({ where: { isDemo: true } });
    if (!existing) {
      await this.createUser();
      this.logger.log('Demo account seeded on admin request (login: demo / demo)');
    } else {
      await this.refreshIfStale(existing.id);
    }
  }

  /** Revoking the rows is what also refuses their access tokens, through `sid`. */
  private async endSessions(): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { revokedAt: null, user: { isDemo: true } },
      data: { revokedAt: new Date() },
    });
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
    if (!(await this.isEnabled())) return this.endSessions();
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
    // An account seeded under an older address follows the rename instead of being duplicated.
    await this.prisma.user.updateMany({
      where: { id: userId, email: { not: DEMO_EMAIL } },
      data: { email: DEMO_EMAIL },
    });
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
    await p.lifeEvent.deleteMany({ where: { userId } });
  }

  private async createUser(): Promise<void> {
    const user = await this.prisma.user.create({
      data: {
        email: DEMO_EMAIL,
        username: 'demo',
        firstName: 'Bill',
        lastName: 'Lionnaire',
        passwordHash: await argon2.hash('demo', { type: argon2.argon2id }),
        isDemo: true,
      },
    });
    await this.seedData(user.id);
  }

  private async seedData(userId: string): Promise<void> {
    const now = new Date();
    const m = buildDemoModel(now);

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        investorProfile: {
          // Counted back from the anchor like every other date here, so "bought his house
          // at 27" stays true on every regeneration.
          birthDate: ymd(
            new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - BIRTH_AGE, 15)),
          ),
          pro: 'cdi',
          owner: true,
          dependents: 2,
          salary: 3200,
          fixedExpenses: 1400,
          taxRate: 9,
          retirementAge: 64,
          // No number of months here: the cushion goal seeded below states it, and
          // GET /profile reads it off that row for the Synthèse tile.
        },
      },
    });
    const catId = await this.seedCategories(userId);
    const assetId = await this.seedAssets(userId);
    await this.seedPrices(assetId, m);
    const accounts = await this.seedAccounts(userId, m);
    await this.seedHoldings(accounts, assetId, m);
    await this.seedManualBalances(accounts, m);
    await this.seedTrades(userId, accounts, assetId, m);
    await this.seedTransactions(accounts, catId, m, now);
    await this.seedGoals(userId, accounts, m);
    await this.seedLifeEvents(userId, now);
    await this.seedSnapshots(userId, m);
  }

  /**
   * The defaults a new account gets, and the way to name one of them afterwards.
   *
   * French, because the demonstration is one account with one ledger and its categories
   * are its data: a visitor reading it in English reads a French reader's budget, the
   * way they would read a real one. The showcase is the English reader's own tree, and
   * `tools/demo-series.mjs` writes its panels from the taxonomy in both languages.
   */
  private async seedCategories(userId: string): Promise<CategoryLookup> {
    await seedDefaultCategories(this.prisma.category, userId, this.locale);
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
    const stock = await asset('stock', 'Air Solide', {
      isin: 'ZZAIRSOLIDE9',
      ticker: 'ASOL',
    });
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
    const acc = (name: DemoLabel, type: string, extra: Record<string, unknown> = {}) =>
      this.prisma.account.create({ data: { userId, name: this.say(name), type, ...extra } });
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
    // Four of the thirteen accounts say what their platform charges a year, in euros, as a
    // rate or as a stated zero, and the others say nothing: the Frais screen draws all
    // four states. `platformFeeAnnual` on this account is the very eighteen euros the
    // `Frais de tenue de compte` operation shows leaving it, so the declaration and the
    // ledger corroborate one fact.
    const checking = await acc({ fr: 'Compte courant', en: 'Current account' }, 'checking', {
      institution: 'Banque du Toucan',
      iban: 'FR7600000000001234567890134',
      bic: 'TOUCFR0PXXX',
      openedAt: monthDate(MONTHS - 1),
      platformFeeAnnual: '18.00',
    });
    const livretA = await acc({ fr: 'Livret A', en: 'Livret A' }, 'savings', {
      institution: 'Banque du Toucan',
      openedAt: monthDate(MONTHS - 1),
      iban: 'FR7600000000001234567890231',
      bic: 'TOUCFR0PXXX',
    });
    const ldds = await acc({ fr: 'LDDS', en: 'LDDS' }, 'savings', {
      institution: 'Banque du Toucan',
      iban: 'FR7600000000001234567890328',
      bic: 'TOUCFR0PXXX',
      openedAt: monthDate(LDDS_AGE),
    });
    const pea = await acc({ fr: 'PEA', en: 'PEA' }, 'pea', {
      institution: 'Parquet Direct',
      openedAt: monthDate(PEA_AGE),
      // No custody fee, which is a declaration and not a silence.
      platformFeeAnnual: '0.00',
    });
    const av = await acc({ fr: 'Assurance-vie', en: 'Life insurance' }, 'av', {
      institution: 'Sérénix',
      openedAt: monthDate(AV_AGE),
      // Management fees on the contract's value, the way a life insurance bills them.
      platformFeeAnnualPct: '0.60',
    });
    const cto = await acc({ fr: 'Compte-titres', en: 'Securities account' }, 'cto', {
      institution: 'Parquet Direct',
      openedAt: monthDate(CTO_AGE),
      // Droits de garde, which a securities account really pays and which appear on no
      // operation: exactly the fee the platform card exists for.
      platformFeeAnnual: '12.00',
    });
    const crypto = await acc({ fr: 'Portefeuille crypto', en: 'Crypto wallet' }, 'crypto_wallet', {
      institution: 'Grimoire',
      openedAt: monthDate(CRYPTO_AGE),
    });
    const crowd = await acc({ fr: 'Crowdlending', en: 'Crowdlending' }, 'crowdlending', {
      institution: 'Brique par Brique',
      // No IBAN: a crowdlending platform holds a wallet rather than a bank account, and
      // the sheet says so with a dash. Which is the point of drawing the row anyway.
      bic: 'BRIQFR0PXXX',
      costBasis: '5000.00',
      openedAt: monthDate(CROWD_AGE),
    });
    const scpi = await acc(
      { fr: 'SCPI Pierre Tranquille', en: 'SCPI Pierre Tranquille' },
      'real_estate',
      {
        institution: 'Pierre Tranquille',
        costBasis: SCPI_COST.toFixed(2),
        openedAt: monthDate(SCPI_AGE),
        realEstateKind: 'scpi',
      },
    );
    const house = await acc({ fr: 'Résidence principale', en: 'Main residence' }, 'real_estate', {
      institution: null,
      openedAt: monthDate(HOUSE_AGE),
      realEstateKind: 'residence_principale',
      areaSqm: 95,
      address: '12 rue des Lilas, Lyon',
      builtYear: 2008,
      details: {
        description: this.say({
          fr: 'Maison familiale avec jardin, quartier calme.',
          en: 'Family house with a garden, in a quiet street.',
        }),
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
    const mortgage = await acc({ fr: 'Prêt immobilier', en: 'Home loan' }, 'loan', {
      institution: 'Banque du Toucan',
      openedAt: monthDate(HOUSE_AGE),
      loanOriginalPrincipal: LOAN_PRINCIPAL.toFixed(2),
      loanRatePct: LOAN_RATE.toFixed(4),
      loanTermMonths: LOAN_TERM,
      linkedAccountId: house.id,
    });
    const studio = await acc({ fr: 'Studio locatif', en: 'Rental studio' }, 'real_estate', {
      institution: null,
      openedAt: monthDate(STUDIO_AGE),
      realEstateKind: 'locatif',
      areaSqm: 24,
      address: '8 rue Garibaldi, Saint-Étienne',
      builtYear: 1978,
      details: {
        description: this.say({
          fr: 'Studio meublé loué, proche centre et transports.',
          en: 'Furnished studio, let, near the centre and the transit lines.',
        }),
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
    const studioMortgage = await acc({ fr: 'Prêt studio', en: 'Studio loan' }, 'loan', {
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

  /**
   * The ledger of `demo-transactions.ts`, written onto the checking account.
   *
   * What each row is, when it lands and why none of it is round is that file's; what is
   * left here is the three columns a row only has once it belongs to a reader.
   */
  private async seedTransactions(
    accounts: DemoAccounts,
    catId: CategoryLookup,
    m: DemoModel,
    now: Date,
  ): Promise<void> {
    await this.prisma.transaction.createMany({
      data: demoTransactions(m, now).map((row, n) => ({
        accountId: accounts.typed.checking,
        date: row.date,
        amount: row.amount.toFixed(2),
        label: this.say(row.label),
        // The demonstration is where the accent folding is easiest to see: half these
        // labels carry one (`Cinéma`, `Intérêts crowdlending`, `Taxe foncière`), and a
        // visitor typing `cinema` has to find them.
        searchText: transactionSearchText(this.say(row.label)),
        categoryId: catId(row.parent, row.child),
        dedupHash: `demo-${n}`,
      })),
    });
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
          name: this.say({ fr: 'Préparer des vacances', en: 'Save for a holiday' }),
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
          name: this.say({ fr: 'Remplacer le canapé', en: 'Replace the sofa' }),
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
          name: this.say({ fr: 'Rénover les fenêtres', en: 'Replace the windows' }),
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
          name: this.say({ fr: 'Sécuriser un apport', en: 'Build a deposit' }),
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
          name: this.say({ fr: 'Acheter un vélo électrique', en: 'Buy an electric bike' }),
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
          name: this.say({ fr: 'Changer la voiture', en: 'Change the car' }),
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
          name: this.say({ fr: 'Remplacer le lave-linge', en: 'Replace the washing machine' }),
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

  /**
   * The ten things only Bill can say about his life, counted back from the anchor in months
   * like every other date here, so his house stays bought at 27. The other twenty-odd items
   * of his Parcours are derived from the accounts, the goals and the profile.
   */
  private async seedLifeEvents(userId: string, now: Date): Promise<void> {
    const on = (age: number, day = 1) =>
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, day));
    const say = (fr: string, en: string) => this.say({ fr, en });
    const month = { precision: 'month', endPrecision: 'month' };
    await this.prisma.lifeEvent.createMany({
      data: [
        {
          type: 'work.studies',
          note: say('BTS puis licence pro, Lyon', 'Vocational degrees, Lyon'),
          startsOn: on(241),
          endsOn: on(196),
          ...month,
        },
        {
          type: 'work.apprenticeship',
          note: say("Bureau d'études, 1 jour sur 2", 'Design office, every other day'),
          startsOn: on(205),
          endsOn: on(194),
          ...month,
        },
        {
          type: 'housing.move',
          note: say('Installation à Lyon', 'Settling in Lyon'),
          startsOn: new Date(Date.UTC(on(196).getUTCFullYear(), 0, 1)),
          precision: 'year',
          approximate: true,
        },
        {
          type: 'work.job',
          note: say("CDI, technicien bureau d'études", 'Permanent job, design technician'),
          startsOn: on(193),
          precision: 'month',
        },
        { type: 'family.pacs', note: say('avec Camille', 'with Camille'), startsOn: on(160, 22) },
        { type: 'family.child_birth', note: 'Léa', startsOn: on(115, 8) },
        {
          type: 'family.marriage',
          note: say('avec Camille', 'with Camille'),
          startsOn: on(87, 13),
        },
        { type: 'family.child_birth', note: 'Hugo', startsOn: on(79, 30) },
        {
          type: 'purchase.car',
          note: say("D'occasion, 9\u202f500\u00a0€", 'Second-hand, €9,500'),
          startsOn: on(41),
          precision: 'month',
        },
        // The step in SALARY_STEPS, seven months back.
        {
          type: 'work.raise',
          note: say('+2,9\u00a0% net', '+2.9% net'),
          startsOn: on(7),
          precision: 'month',
        },
      ].map((e) => ({ ...e, userId })),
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
