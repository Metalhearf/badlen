import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import type { BigNumber } from '@prisma/orm-postgres/runtime';
import type { CreateInput } from '@prisma/orm-postgres/orm-client';
import { toBig } from '../prisma/columns';
import type { Contract } from '../prisma/contract';
import { DB, type Db } from '../prisma/db';
import { toJson } from '../common/json';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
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

/** The columns an account is seeded with beside its owner, name and type. */
type AccountColumns = Partial<CreateInput<Contract, 'Account', 'public'>>;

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

/** Six months of 1 800 sits under the Livret A funding it: a cushion met beside projects not yet. */
const DEMO_CUSHION_EXPENSES = 1800;
const DEMO_CUSHION_MONTHS = 6;

/**
 * Seeds the demonstration account: a modest household portfolio with 16
 * years of history (checking, two savings books, PEA, life insurance, a securities
 * account, a little crypto, crowdlending, an SCPI, a home and a small rental
 * studio, each property with its own loan). The figures come from `demo-model.ts`
 * and are illustrative, not real.
 *
 * Seeded at boot under `DEMO_SEED_ENABLED`, which production ignores: the online demo
 * (apps/demo) seeds a fresh database at every page load, and a development stack
 * re-anchors its copy to today at each start, so "the last three months" really are.
 */
@Injectable()
export class DemoSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoSeedService.name);

  /** Fixed for the account's life, like a reader's own: nothing retranslates the seeded names. */
  private readonly locale: Locale;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService<AppConfig, true>,
    // Absent where a test builds the seed by hand, which then stores no bank key.
    private readonly secrets?: SecretCryptoService,
  ) {
    const locale = this.config.get('DEMO_SEED_LOCALE', { infer: true });
    // Refused here, or it surfaces as `name: undefined` far away in a database write.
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

  /** A database not yet up must not kill the boot: seeding waits for the next start. */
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
    if (!this.config.get('DEMO_SEED_ENABLED', { infer: true })) {
      // One left by an earlier start would answer to the published password.
      const count = await this.db.orm.public.User.where({ isDemo: true }).deleteAndCount();
      if (count) this.logger.warn('Demo account removed: the demonstration is off');
      return;
    }
    const existing = await this.db.orm.public.User.where({ isDemo: true }).first();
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

  /** Regenerates only if the newest point is no longer today. */
  private async refreshIfStale(userId: string): Promise<void> {
    const newest = await this.db.orm.public.NetWorthSnapshot.where({ userId })
      .orderBy((s) => s.date.desc())
      .select('date')
      .first();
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
    const { db } = this;
    await db.orm.public.NetWorthSnapshot.where({ userId }).deleteAndCount();
    await db.orm.public.Trade.where({ userId }).deleteAndCount();
    await db.orm.public.Transaction.where((t) => t.account.some({ userId })).deleteAndCount();
    await db.orm.public.ManualBalance.where((b) => b.account.some({ userId })).deleteAndCount();
    await db.orm.public.Holding.where((h) => h.account.some({ userId })).deleteAndCount();
    await db.orm.public.PriceHistory.where((p) => p.asset.some({ userId })).deleteAndCount();
    await db.orm.public.CategoryRule.where({ userId }).deleteAndCount();
    await db.orm.public.Account.where({ userId }).deleteAndCount();
    await db.orm.public.Asset.where({ userId }).deleteAndCount();
    await db.orm.public.Category.where({ userId }).deleteAndCount();
    await db.orm.public.Goal.where({ userId }).deleteAndCount();
    await db.orm.public.LifeEvent.where({ userId }).deleteAndCount();
  }

  private async createUser(): Promise<void> {
    const user = await this.db.orm.public.User.create({
      email: DEMO_EMAIL,
      username: 'demo',
      firstName: 'Bill',
      lastName: 'Lionnaire',
      passwordHash: await argon2.hash('demo', { type: argon2.argon2id }),
      isDemo: true,
    });
    await this.seedData(user.id);
  }

  private async seedData(userId: string): Promise<void> {
    const now = new Date();
    const m = buildDemoModel(now);

    await this.db.orm.public.User.where({ id: userId }).updateAll({
      avatarIcon: 'Rocket',
      avatarColor: 'gold',
      investorProfile: toJson({
        // Counted back from the anchor, so his age at each event survives regeneration.
        birthDate: ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - BIRTH_AGE, 15))),
        pro: 'cdi',
        owner: true,
        dependents: 2,
        salary: 3200,
        fixedExpenses: 1400,
        taxRate: 9,
        retirementAge: 64,
        // The months live on the cushion goal seeded below.
      }),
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
    await this.seedBankKey(userId);
  }

  /** A stored bank key that signs nothing, beside the current account `demoBankLink` links. */
  private async seedBankKey(userId: string): Promise<void> {
    if (!this.secrets) return;
    const { Credential } = this.db.orm.public;
    await Credential.where({ userId, provider: 'enablebanking' }).deleteAndCount();
    await Credential.create({
      userId,
      provider: 'enablebanking',
      label: '00000000-0000-4000-8000-00000000d3e2',
      ...this.secrets.encrypt(
        'demonstration key, signs nothing',
        secretContext.credential(userId, 'enablebanking'),
      ),
    });
  }

  /** French: the demo's categories are its reader's data, read as such in English too. */
  private async seedCategories(userId: string): Promise<CategoryLookup> {
    await seedDefaultCategories(this.db, userId, this.locale);
    const cats = await this.db.orm.public.Category.where({ userId }).all();
    /** By seed key, never by name; throws, since null would file an operation nowhere. */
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
    const asset = (
      kind: string,
      name: string,
      extra: { isin?: string; ticker?: string; coingeckoId?: string; ter?: BigNumber },
    ) => this.db.orm.public.Asset.create({ userId, kind, name, ...extra });
    // Invented names; the ISINs use the user-assigned `ZZ` prefix, so none can name a real
    // security, with a valid check digit. Only the funds state an ongoing charge.
    const etf = await asset('etf', 'Mappemonde Actions UCITS ETF', {
      isin: 'ZZMAPMONDE17',
      ticker: 'MAPM.ZZ',
      ter: toBig(ETF_TER.toFixed(4)),
    });
    const fund = await asset('fund', 'Fonds Multisupport Prudent', {
      isin: 'ZZPRUDENT012',
      ter: toBig(FUND_TER.toFixed(4)),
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

  /** Monthly over the span, then daily recently, so a one-month chart has a point per day. */
  private async seedPrices(assetId: Record<PriceKey, string>, m: DemoModel): Promise<void> {
    const priceRows: { assetId: string; date: Date; price: BigNumber }[] = [];
    for (const key of Object.keys(assetId) as PriceKey[]) {
      const oldest = key === 'btc' || key === 'eth' ? CRYPTO_AGE : MONTHS - 1;
      for (const { date, age } of m.priceDates) {
        if (age > oldest) continue;
        priceRows.push({
          assetId: assetId[key],
          date,
          price: toBig(m.price[key](age).toFixed(8)),
        });
      }
    }
    await this.db.orm.public.PriceHistory.createAndCount(priceRows);
  }

  /** The thirteen accounts, and which of them the later steps have to name. */
  private async seedAccounts(userId: string, m: DemoModel): Promise<DemoAccounts> {
    const { monthDate } = m;
    const acc = (name: DemoLabel, type: string, extra: AccountColumns = {}) =>
      this.db.orm.public.Account.create({ userId, name: this.say(name), type, ...extra });
    // Parody brands; regulated product names (Livret A, PEA…) are kept. IBANs and BICs are
    // valid in shape but use bank codes allotted to nobody. Four accounts declare platform
    // fees in each state the Frais screen draws.
    const checking = await acc({ fr: 'Compte courant', en: 'Current account' }, 'checking', {
      institution: 'Banque du Toucan',
      iban: 'FR7600000000001234567890134',
      bic: 'TOUCFR0PXXX',
      openedAt: monthDate(MONTHS - 1),
      platformFeeAnnual: toBig('18.00'),
      ...demoBankLink(new Date()),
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
      platformFeeAnnual: toBig('0.00'),
    });
    const av = await acc({ fr: 'Assurance-vie', en: 'Life insurance' }, 'av', {
      institution: 'Sérénix',
      openedAt: monthDate(AV_AGE),
      // Management fees on the contract's value, the way a life insurance bills them.
      platformFeeAnnualPct: toBig('0.60'),
    });
    const cto = await acc({ fr: 'Compte-titres', en: 'Securities account' }, 'cto', {
      institution: 'Parquet Direct',
      openedAt: monthDate(CTO_AGE),
      // Custody fees appear on no operation: what the platform card is for.
      platformFeeAnnual: toBig('12.00'),
    });
    const crypto = await acc({ fr: 'Portefeuille crypto', en: 'Crypto wallet' }, 'crypto_wallet', {
      institution: 'Grimoire',
      openedAt: monthDate(CRYPTO_AGE),
    });
    const crowd = await acc({ fr: 'Crowdlending', en: 'Crowdlending' }, 'crowdlending', {
      institution: 'Brique par Brique',
      // No IBAN: a crowdlending wallet is not a bank account.
      bic: 'BRIQFR0PXXX',
      costBasis: toBig('5000.00'),
      openedAt: monthDate(CROWD_AGE),
    });
    const scpi = await acc(
      { fr: 'SCPI Pierre Tranquille', en: 'SCPI Pierre Tranquille' },
      'real_estate',
      {
        institution: 'Pierre Tranquille',
        costBasis: toBig(SCPI_COST.toFixed(2)),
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
      loanOriginalPrincipal: toBig(LOAN_PRINCIPAL.toFixed(2)),
      loanRatePct: toBig(LOAN_RATE.toFixed(4)),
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
      loanOriginalPrincipal: toBig(STUDIO_PRINCIPAL.toFixed(2)),
      loanRatePct: toBig(STUDIO_RATE.toFixed(4)),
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
    // No `feesTotal`: a line with dated orders reads its fees off them.
    for (const key of Object.keys(assetId) as PriceKey[]) {
      await this.db.orm.public.Holding.create({
        accountId: accounts.holder[key],
        assetId: assetId[key],
        quantity: toBig(m.quantity[key].toFixed(8)),
        costBasis: toBig(m.costBasis[key].toFixed(2)),
      });
    }
  }

  /** Every balance the demonstration states by hand, on the day it was stated. */
  private async seedManualBalances(accounts: DemoAccounts, m: DemoModel): Promise<void> {
    // One cash reading on the PEA, none on the wallet or the compte-titres: the Espèces card's
    // three states.
    await this.db.orm.public.ManualBalance.create({
      accountId: accounts.pea,
      date: m.peaCash.date,
      balance: toBig(m.peaCash.amount.toFixed(2)),
    });

    /**
     * Each hand-valued account gets a history of typed balances from the model, ending on
     * today's figure, so its Performance and Mouvements tabs have something to show.
     */
    // A `Record` over the model's keys, so a run without an account fails the build.
    for (const [key, accountId] of Object.entries(accounts.typed) as [DemoBalanceKey, string][]) {
      await this.db.orm.public.ManualBalance.createAndCount(
        m.typedBalances[key].map((point) => ({
          accountId,
          date: point.date,
          balance: toBig(point.balance.toFixed(2)),
          changeKind: point.changeKind,
        })),
      );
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
    await this.db.orm.public.Trade.createAndCount(
      m.lots.map((l) => ({
        userId,
        accountId: accounts.holder[l.asset],
        assetId: assetId[l.asset],
        date: monthDate(l.age),
        side: 'buy',
        quantity: toBig(l.quantity.toFixed(8)),
        unitPrice: toBig(l.unitPrice.toFixed(8)),
        amount: toBig(l.amount.toFixed(2)),
        fee: toBig(l.fee.toFixed(2)),
        source: 'demo',
      })),
    );
  }

  /** The ledger of `demo-transactions.ts`, on the checking account. */
  private async seedTransactions(
    accounts: DemoAccounts,
    catId: CategoryLookup,
    m: DemoModel,
    now: Date,
  ): Promise<void> {
    await this.db.orm.public.Transaction.createAndCount(
      demoTransactions(m, now).map((row, n) => ({
        accountId: accounts.typed.checking,
        date: row.date,
        amount: toBig(row.amount.toFixed(2)),
        label: this.say(row.label),
        searchText: transactionSearchText(this.say(row.label)),
        categoryId: catId(row.parent, row.child),
        dedupHash: `demo-${n}`,
      })),
    );
  }

  /**
   * A funded cushion and seven projects, one per label a goal row can show:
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
   * Creation dates count back from the anchor, so an overdue goal stays overdue. An account
   * funds at most one goal, and only typed-balance accounts do, so states never drift with
   * the market. The rhythms total 360 € a month, under what the ledger can spare
   * (`demo-seed.test.ts` checks it).
   */
  private async seedGoals(userId: string, accounts: DemoAccounts, m: DemoModel): Promise<void> {
    const { monthDate } = m;
    await this.db.orm.public.Goal.createAndCount([
      {
        userId,
        kind: 'cushion',
        name: 'cushion',
        targetAmount: toBig((DEMO_CUSHION_EXPENSES * DEMO_CUSHION_MONTHS).toFixed(2)),
        monthlyExpenses: toBig(DEMO_CUSHION_EXPENSES.toFixed(2)),
        monthsCovered: DEMO_CUSHION_MONTHS,
        accountIds: [accounts.typed.livretA],
      },
      {
        userId,
        kind: 'project',
        name: this.say({ fr: 'Préparer des vacances', en: 'Save for a holiday' }),
        icon: 'Umbrella',
        targetAmount: toBig('3000.00'),
        horizonMonths: 10,
        accountIds: [],
        createdAt: monthDate(2),
      },
      {
        userId,
        kind: 'project',
        name: this.say({ fr: 'Remplacer le canapé', en: 'Replace the sofa' }),
        icon: 'ShoppingCart',
        targetAmount: toBig('1500.00'),
        horizonMonths: 24,
        contributionAmount: toBig('100.00'),
        contributionFrequency: 'month',
        accountIds: [],
        createdAt: monthDate(1),
      },
      {
        // 56 months to cover against 60: lands within the last tenth.
        userId,
        kind: 'project',
        name: this.say({ fr: 'Rénover les fenêtres', en: 'Replace the windows' }),
        icon: 'Wrench',
        targetAmount: toBig('12000.00'),
        horizonMonths: 60,
        contributionAmount: toBig('120.00'),
        contributionFrequency: 'month',
        accountIds: [accounts.typed.crowd],
        createdAt: monthDate(0),
      },
      {
        // 40 months against 36 left: four months late.
        userId,
        kind: 'project',
        name: this.say({ fr: 'Sécuriser un apport', en: 'Build a deposit' }),
        icon: 'House',
        targetAmount: toBig('10000.00'),
        horizonMonths: 48,
        contributionAmount: toBig('100.00'),
        contributionFrequency: 'month',
        accountIds: [accounts.typed.ldds],
        createdAt: monthDate(12),
      },
      {
        userId,
        kind: 'project',
        name: this.say({ fr: 'Acheter un vélo électrique', en: 'Buy an electric bike' }),
        icon: 'Bike',
        targetAmount: toBig('2200.00'),
        horizonMonths: 12,
        accountIds: [accounts.typed.checking],
        createdAt: monthDate(6),
      },
      {
        // No rhythm: 50 € a month for three years and zero held would contradict itself.
        userId,
        kind: 'project',
        name: this.say({ fr: 'Changer la voiture', en: 'Change the car' }),
        icon: 'Car',
        targetAmount: toBig('6000.00'),
        horizonMonths: 24,
        accountIds: [],
        createdAt: monthDate(36),
      },
      {
        userId,
        kind: 'project',
        name: this.say({ fr: 'Remplacer le lave-linge', en: 'Replace the washing machine' }),
        icon: 'PiggyBank',
        targetAmount: toBig('700.00'),
        horizonMonths: null,
        contributionAmount: toBig('40.00'),
        contributionFrequency: 'month',
        accountIds: [],
        createdAt: monthDate(1),
      },
    ]);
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
    await this.db.orm.public.LifeEvent.createAndCount(
      [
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
    );
  }

  /** The stored net-worth history, one point a month. */
  private async seedSnapshots(userId: string, m: DemoModel): Promise<void> {
    await this.db.orm.public.NetWorthSnapshot.createAndCount(
      m.snapshots.map((s) => ({
        userId,
        date: s.date,
        gross: toBig(s.gross.toFixed(2)),
        liabilities: toBig(s.liabilities.toFixed(2)),
        net: toBig(s.net.toFixed(2)),
        breakdown: toJson({
          byCat: Object.fromEntries(Object.entries(s.byCat).map(([k, v]) => [k, v.toFixed(2)])),
        }),
      })),
    );
  }
}

/**
 * The current account as a bank reads it, so the syncs screen shows what it is for: a
 * fictional bank and reads dated around the visit. Nothing reads it: the scheduler skips the
 * demonstration account, and the static demonstration's tab has no network.
 */
function demoBankLink(now: Date) {
  const hours = (n: number) => new Date(now.getTime() + n * 3_600_000).toISOString();
  return {
    syncMode: 'connector',
    connectorMeta: toJson({
      provider: 'enablebanking',
      sessionId: '00000000-0000-4000-8000-00000000d3e0',
      accountUid: '00000000-0000-4000-8000-00000000d3e1',
      identificationHash: 'demonstration',
      authorizedAt: hours(-24 * 40),
      validUntil: hours(24 * 140),
      bank: { name: 'Banque du Toucan', country: 'FR' },
      lastRead: hours(-2),
      imported: 4,
    }),
  };
}
