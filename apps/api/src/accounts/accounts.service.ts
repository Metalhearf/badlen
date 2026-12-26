import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { BigNumber } from '@prisma/orm-postgres/runtime';
import { Decimal } from 'decimal.js';
import {
  clip,
  isRealDay,
  normalizeBic,
  normalizeIban,
  openingDateAllowsFuture,
} from '@badlen/shared';
import { toBig, toDecimal } from '../prisma/columns';
import type { Models } from '../prisma/contract';
import { DB, type Db } from '../prisma/db';
import { LOT_WALK } from '../common/lot-quantity';
import { compositeKey } from '../common/composite-key';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { BtcService } from '../integrations/btc.service';
import { EthService, KNOWN_TOKEN_CONTRACTS } from '../integrations/eth.service';
import { PriceService } from '../integrations/price.service';
import { OpenFigiService } from '../integrations/openfigi.service';
import { EtfPriceService, YAHOO } from '../integrations/etf-price.service';
import { EtfCompositionService } from '../integrations/etf-composition.service';
import { SourceUnavailableError } from '../integrations/http';
import { refuseMalformedAddress, type ChainBalanceResult } from '../integrations/chain.types';
import type {
  CreateAccountDto,
  PatchAccountDto,
  AddBalanceDto,
  AddHoldingDto,
  AddCryptoHoldingDto,
  PatchHoldingDto,
  PatchBalanceDto,
  LinkAddressDto,
} from './dto';
import { utcToday, startOfUtcDay, ymd } from '../common/date-utc';
import { toJson, readConnectorMeta, type CryptoMeta } from '../common/json';
import { msg, msgWith, type MessageKey } from '../common/errors';
import { forcedSymbolKey } from '../settings/settings.service';
import {
  VALUATION_CURRENCY,
  isValuationCurrency,
  storablePrice,
} from '../common/valuation-currency';
import { bankSessionsOf, closeBankSessions } from '../bank-sync/close-sessions';
import { refuseArchived, writableAccount } from '../common/writable-account';

/** A token's symbol and name are any contract's choice, and reach the reader's assistant. */
const TOKEN_TEXT_MAX = 64;

type AccountRow = Scalars<Models.public_Account>;
type HoldingRow = Scalars<Models.public_Holding>;
type ManualBalanceRow = Scalars<Models.public_ManualBalance>;

/** An account as a route answers it: the connector's identifiers stay on the server. */
const shown = ({ connectorMeta: _, ...account }: AccountRow): Omit<AccountRow, 'connectorMeta'> =>
  account;

/**
 * The row a write by id found. Every such write follows the read that checked the row is the
 * reader's, so only a concurrent delete gets here, and it is answered as the read would have.
 */
function stillThere<T>(row: T | null, missing: MessageKey): T {
  if (row === null) throw new NotFoundException(msg(missing));
  return row;
}

/** A stated `YYYY-MM-DD` entry date at UTC midnight, the day price dates are stored on. */
function entryDay(value: string | null | undefined): Date | null {
  return value ? startOfUtcDay(new Date(`${value}T00:00:00.000Z`)) : null;
}

/** Fingerprint of one entry lot; through Decimal, so `12.5` and `12.500…` are one purchase. */
function holdingKey(day: string, ...amounts: (BigNumber | string | null | undefined)[]): string {
  return compositeKey(
    day,
    ...amounts.map((a) =>
      a == null ? '' : (typeof a === 'string' ? new Decimal(a) : toDecimal(a)).toString(),
    ),
  );
}

/** A repair's answer, and the earliest day it changed: where stored history is recomputed from. */
export interface Repair<T> {
  result: T;
  from: Date;
}

/** A repair that may move no figure (labelling a step), so `from` is null: nothing to recompute. */
export interface Restatement<T> {
  result: T;
  from: Date | null;
}

/** Where the rebuilt history of one line begins, which is what a repair to it invalidates. */
function historyStartOf(holding: { entryDate: Date | null; createdAt: Date }): Date {
  return startOfUtcDay(holding.entryDate ?? holding.createdAt);
}

/** What one refresh did, in three outcomes that must not be confused. */
export interface RefreshReport {
  /** Lines that now carry a fresh price a total can actually read. */
  refreshed: number;
  /** Lines that kept whatever price they already had, if any. */
  unpriced: number;
  /** Lines quoted in another currency: stored, but read by no total since nothing converts. */
  foreignCurrency: number;
}

/**
 * What the buy orders of one account add up to, a starting point for the reader's stated
 * contributions (see `contributionEstimate`). The count and span let them weigh it.
 */
export interface ContributionEstimate {
  /** What the counted orders add up to, in euros, `"0.00"` when there are none. */
  amountEur: string;
  orders: number;
  /** Buy orders left out because they are quoted in another currency, nothing converts. */
  otherCurrencyOrders: number;
  /** The span the counted orders cover (`YYYY-MM-DD`), null when there are none. */
  from: string | null;
  to: string | null;
}

@Injectable()
export class AccountsService {
  private readonly logger = new Logger(AccountsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly secrets: SecretCryptoService,
    private readonly btc: BtcService,
    private readonly eth: EthService,
    private readonly price: PriceService,
    private readonly openFigi: OpenFigiService,
    private readonly etfPrice: EtfPriceService,
    private readonly etfComposition: EtfCompositionService,
  ) {}

  /** `readsAccounts` false, for a key without `accounts:read`: a wallet with an address is refused, for the answer would say whether it is watched. */
  async create(userId: string, dto: CreateAccountDto, readsAccounts = true) {
    // Nothing converts money, so another currency would be summed as euros: refused.
    const currency = dto.currency?.trim().toUpperCase() ?? VALUATION_CURRENCY;
    if (!isValuationCurrency(currency)) {
      throw new BadRequestException(msgWith('account.currencyNotConverted', currency));
    }

    // Checked before anything is written, so a refused date leaves no half-made account.
    if (dto.openedAt) this.refuseADayThisDateCannotHave(dto.type, dto.openedAt);

    let connectorMeta: CryptoMeta | undefined;
    // A wallet is on-chain (chain + address) or typed by hand: either both or neither.
    if (dto.type === 'crypto_wallet' && (dto.chain || dto.address)) {
      if (!dto.chain || !dto.address) {
        throw new BadRequestException(msg('account.cryptoNeedsAddress'));
      }
      // Whether the address is already watched is an accounts:read fact, and the refusal would tell it.
      if (!readsAccounts) throw new ForbiddenException(msg('account.addressNeedsRead'));
      connectorMeta = { chain: dto.chain, address: dto.address.trim() };
      await this.refuseAddress(userId, connectorMeta);
    }

    const account = await this.db.orm.public.Account.create({
      userId,
      name: dto.name,
      type: dto.type,
      ...(dto.institution !== undefined ? { institution: dto.institution } : {}),
      currency,
      ...(dto.openedAt ? { openedAt: new Date(dto.openedAt) } : {}),
      // Only a passbook is a regulated savings product.
      ...(dto.type === 'savings' && dto.savingsProduct
        ? { savingsProduct: dto.savingsProduct }
        : {}),
      syncMode: connectorMeta ? 'connector' : 'manual',
      ...(connectorMeta ? { connectorMeta: toJson(connectorMeta) } : {}),
    });

    if (connectorMeta) await this.firstRead(userId, account.id);
    return shown(account);
  }

  /**
   * Gives a wallet that exists the address it is read from from now on. Its name, its
   * lines and its past stay: a line of the coin the chain reports is the one the read
   * updates (`upsertCryptoAsset`), so it keeps its entry date and its lots.
   */
  async linkAddress(userId: string, id: string, dto: LinkAddressDto) {
    const account = await this.ownedAccount(userId, id);
    if (account.type !== 'crypto_wallet') {
      throw new BadRequestException(msg('account.notSyncableWallet'));
    }
    const meta: CryptoMeta = { chain: dto.chain, address: dto.address.trim() };
    await this.refuseAddress(userId, meta, id);
    const linked = stillThere(
      await this.db.orm.public.Account.where({ id }).updateFirst({
        syncMode: 'connector',
        connectorMeta: toJson(meta),
      }),
      'account.notFound',
    );
    await this.firstRead(userId, id);
    return shown(linked);
  }

  /** Back to lines typed by hand, holding what the last read found. Nothing is deleted. */
  async unlinkAddress(userId: string, id: string) {
    const account = await this.ownedAccount(userId, id);
    if (!readConnectorMeta(account)) {
      throw new BadRequestException(msg('account.notSyncableWallet'));
    }
    const manual = stillThere(
      await this.db.orm.public.Account.where({ id }).updateFirst({
        syncMode: 'manual',
        connectorMeta: null,
      }),
      'account.notFound',
    );
    return shown(manual);
  }

  /** An address of the wrong shape, or one another wallet of this reader already reads. */
  private async refuseAddress(userId: string, meta: CryptoMeta, exceptId?: string) {
    refuseMalformedAddress(meta.chain, meta.address);
    // Two wallets reading one address would count its coins twice in the net worth.
    const wallets = await this.db.orm.public.Account.where({ userId, type: 'crypto_wallet' })
      .with((q) => exceptId && q.where((a) => a.id.neq(exceptId)))
      .select('name', 'connectorMeta')
      .all();
    // An Ethereum address is the same in either case; a legacy Bitcoin one is not.
    const key = (a: string) => (meta.chain === 'ETH' ? a.toLowerCase() : a);
    const taken = wallets.find((w) => {
      const m = readConnectorMeta(w);
      return m?.chain === meta.chain && key(m.address) === key(meta.address);
    });
    if (taken) throw new ConflictException(msgWith('account.addressTaken', taken.name));
  }

  /**
   * The read that follows a new address. The account exists by then, so a chain or a
   * price source that is down must not turn into an error that says nothing was saved:
   * the wallet keeps its address and the reader's next sync says which source was missing.
   */
  private async firstRead(userId: string, id: string) {
    try {
      await this.sync(userId, id);
    } catch (err) {
      if (!(err instanceof ServiceUnavailableException)) throw err;
      this.logger.warn(`Wallet ${id} saved without a first read: ${err.message}`);
    }
  }

  /**
   * Refuses a day that does not exist and, where this kind of date has no tomorrow
   * (`openingDateAllowsFuture`), a day ahead. Both rules live here because every door
   * writes this column.
   *
   * One day of tolerance: a reader's own day runs at most one day ahead of UTC (offsets
   * reach UTC+14), so `utcToday + 1` never refuses a day the reader calls today, with no
   * client clock to trust. The cards keep the stricter local-calendar check.
   */
  private refuseADayThisDateCannotHave(type: string, openedAt: string): void {
    if (!isRealDay(openedAt)) throw new BadRequestException(msg('account.openedAtNotADay'));
    if (openingDateAllowsFuture(type)) return;
    const furthestDayStillTheirs = new Date(utcToday().getTime() + 86_400_000);
    if (startOfUtcDay(new Date(`${openedAt}T00:00:00.000Z`)) > furthestDayStillTheirs) {
      throw new BadRequestException(msg('account.openedAtInTheFuture'));
    }
  }

  async patch(userId: string, id: string, dto: PatchAccountDto) {
    const existing = await this.ownedAccount(userId, id);
    if (dto.openedAt) this.refuseADayThisDateCannotHave(existing.type, dto.openedAt);
    if (dto.platformFeeAnnual && dto.platformFeeAnnualPct) {
      throw new BadRequestException(msg('account.platformFeeTwoUnits'));
    }
    const {
      name,
      institution,
      costBasis,
      areaSqm,
      builtYear,
      loanOriginalPrincipal,
      loanRatePct,
      loanTermMonths,
      archived,
      archivedAt,
      openedAt,
      realEstateKind,
      savingsProduct,
      address,
      details,
      linkedAccountId,
      iban,
      bic,
      contributions,
      platformFeeAnnual,
      platformFeeAnnualPct,
      taxSocialPct,
      taxIncomePct,
      taxMaturedIncomePct,
    } = dto;
    // A plain column, not a foreign key: nothing else would refuse another reader's id.
    // Empty string unlinks.
    if (linkedAccountId) await this.ownedAccount(userId, linkedAccountId);
    // Out of the syncs list, an archived account would keep a consent nothing could close.
    const unlink =
      archived === true &&
      (existing.connectorMeta as { provider?: string } | null)?.provider === 'enablebanking';
    const account = stillThere(
      await this.db.orm.public.Account.where({ id }).updateFirst({
        ...(name !== undefined ? { name } : {}),
        ...(institution !== undefined ? { institution } : {}),
        ...(costBasis !== undefined ? { costBasis: toBig(costBasis) } : {}),
        ...(areaSqm !== undefined ? { areaSqm } : {}),
        ...(builtYear !== undefined ? { builtYear } : {}),
        ...(loanOriginalPrincipal !== undefined
          ? { loanOriginalPrincipal: toBig(loanOriginalPrincipal) }
          : {}),
        ...(loanRatePct !== undefined ? { loanRatePct: toBig(loanRatePct) } : {}),
        ...(loanTermMonths !== undefined ? { loanTermMonths } : {}),
        ...(linkedAccountId !== undefined ? { linkedAccountId: linkedAccountId || null } : {}),
        ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
        ...(archivedAt ? { archivedAt: new Date(`${archivedAt}T00:00:00.000Z`) } : {}),
        ...(openedAt !== undefined ? { openedAt: openedAt ? new Date(openedAt) : null } : {}),
        // An empty string clears a field, to null and never to zero: null means "not told".
        ...(realEstateKind !== undefined ? { realEstateKind: realEstateKind || null } : {}),
        ...(savingsProduct !== undefined ? { savingsProduct: savingsProduct || null } : {}),
        ...(address !== undefined ? { address: address || null } : {}),
        // Stored the one way they are compared: upper case, no separators.
        ...(iban !== undefined ? { iban: iban ? normalizeIban(iban) : null } : {}),
        ...(bic !== undefined ? { bic: bic ? normalizeBic(bic) : null } : {}),
        // Figure and date written and cleared together; the date is when the reader said it.
        ...(contributions !== undefined
          ? {
              contributionsEur: toBig(contributions || null),
              contributionsStatedAt: contributions ? new Date() : null,
            }
          : {}),
        // One unit at a time: a figure in one clears the other.
        ...(platformFeeAnnual !== undefined
          ? {
              platformFeeAnnual: toBig(platformFeeAnnual || null),
              ...(platformFeeAnnual ? { platformFeeAnnualPct: null } : {}),
            }
          : {}),
        ...(platformFeeAnnualPct !== undefined
          ? {
              platformFeeAnnualPct: toBig(platformFeeAnnualPct || null),
              ...(platformFeeAnnualPct ? { platformFeeAnnual: null } : {}),
            }
          : {}),
        // Null falls back on the shipped rates (packages/shared/src/tax.ts); zero is a real rate.
        ...(taxSocialPct !== undefined ? { taxSocialPct: toBig(taxSocialPct || null) } : {}),
        ...(taxIncomePct !== undefined ? { taxIncomePct: toBig(taxIncomePct || null) } : {}),
        ...(taxMaturedIncomePct !== undefined
          ? { taxMaturedIncomePct: toBig(taxMaturedIncomePct || null) }
          : {}),
        ...(details !== undefined ? { details: toJson(details) } : {}),
        ...(unlink ? { syncMode: 'manual', connectorMeta: null } : {}),
      }),
      'account.notFound',
    );
    if (unlink) await this.closeSessionsLeftBy(userId, existing);
    return shown(account);
  }

  async remove(userId: string, id: string): Promise<void> {
    const account = await this.ownedAccount(userId, id);
    stillThere(await this.db.orm.public.Account.where({ id }).deleteFirst(), 'account.notFound');
    await this.closeSessionsLeftBy(userId, account);
  }

  /** The bank keeps a consent until told otherwise, unless another account still reads it. */
  private async closeSessionsLeftBy(userId: string, account: { connectorMeta: unknown }) {
    const kept = bankSessionsOf(
      await this.db.orm.public.Account.where({ userId }).select('connectorMeta').all(),
    );
    const gone = [...bankSessionsOf([account])].filter((s) => !kept.has(s));
    await closeBankSessions(this.db, this.secrets, userId, gone);
  }

  /** `readsAccounts` false, for a key without `accounts:read`: the answer is what was sent, not the stored row. */
  async setBalance(userId: string, id: string, dto: AddBalanceDto, readsAccounts: boolean) {
    const row = await this.addBalance(userId, id, dto);
    if (readsAccounts) return row;
    const { accountId, date, balance, currency } = row;
    return { accountId, date, balance, currency };
  }

  async addBalance(userId: string, id: string, dto: AddBalanceDto) {
    const account = await writableAccount(this.db, userId, id);
    const date = dto.date ? new Date(dto.date) : new Date();
    const day = startOfUtcDay(date);
    const before = await this.predecessors(id);
    const balance = toBig(dto.balance);
    const result = await this.db.orm.public.ManualBalance.upsert({
      create: { accountId: id, date: day, balance, currency: account.currency },
      update: { balance },
      conflictOn: ['accountId', 'date'],
    });
    await this.forgetRepairedSteps(id, before);
    return result;
  }

  /**
   * Re-reads a wallet from its chain. No chain is a 503 naming the explorer; no price
   * source still writes the quantities, and `unpriced` counts the lines left unpriced.
   */
  async sync(userId: string, id: string): Promise<{ synced: number; unpriced: number }> {
    const account = await writableAccount(this.db, userId, id);
    const meta = readConnectorMeta(account);
    if (account.type !== 'crypto_wallet' || !meta?.address) {
      throw new BadRequestException(msg('account.notSyncableWallet'));
    }

    let result: ChainBalanceResult;
    try {
      if (meta.chain === 'BTC') {
        result = await this.btc.getBalance(meta.address);
      } else {
        const moralisKey = await this.userKey(userId, 'moralis');
        result = await this.eth.getBalance(meta.address, { moralisKey });
      }
    } catch (err) {
      throw this.asOutage(err);
    }

    // A source can list nothing for a wallet that still holds plenty: only a second empty
    // answer, a day after the first, empties the account.
    const { emptySince, ...rest } = account.connectorMeta as { emptySince?: string };
    const writeMeta = (data: object) =>
      this.db.orm.public.Account.where({ id }).updateAndCount({ connectorMeta: toJson(data) });
    if (
      result.balances.length === 0 &&
      (
        await this.db.orm.public.Holding.where({ accountId: id }).aggregate((a) => ({
          n: a.count(),
        }))
      ).n > 0 &&
      !(Date.now() - Date.parse(emptySince ?? '') >= 86_400_000)
    ) {
      if (!emptySince) await writeMeta({ ...rest, emptySince: new Date().toISOString() });
      return { synced: 0, unpriced: 0 };
    }
    if (emptySince) await writeMeta(rest);

    const priceIds = result.balances.map((b) => b.coingeckoId).filter((x): x is string => !!x);
    let prices: Record<string, number> = {};
    try {
      prices = await this.price.getCryptoPricesEur(priceIds);
    } catch (err) {
      if (!(err instanceof SourceUnavailableError)) throw err;
      this.logger.warn(`Wallet ${id} synced without fresh prices: ${err.message}`);
    }
    let unpriced = 0;
    const today = utcToday();
    const keptAssetIds: string[] = [];

    for (const bal of result.balances) {
      const asset = bal.contract
        ? await this.upsertTokenAsset(userId, id, `${result.chain}:${bal.contract}`, bal)
        : await this.upsertCryptoAsset(userId, bal.symbol, bal.name, bal.coingeckoId);
      keptAssetIds.push(asset.id);

      // Two lines of one coin typed by hand become the one line the chain reports: the oldest.
      const [existingHolding, ...twins] = await this.db.orm.public.Holding.where({
        accountId: id,
        assetId: asset.id,
      })
        .orderBy((h) => h.createdAt.asc())
        .select('id')
        .all();
      if (existingHolding) {
        await this.db.orm.public.Holding.where({ id: existingHolding.id }).updateAndCount({
          quantity: toBig(bal.quantity),
        });
        if (twins.length) {
          const ids = twins.map((h) => h.id);
          await this.db.orm.public.Holding.where((h) => h.id.in(ids)).deleteAndCount();
        }
      } else {
        await this.db.orm.public.Holding.create({
          accountId: id,
          assetId: asset.id,
          quantity: toBig(bal.quantity),
        });
      }

      const price = bal.coingeckoId ? prices[bal.coingeckoId] : undefined;
      if (price !== undefined && storablePrice(price)) {
        await this.upsertDailyPrice(asset.id, today, price, VALUATION_CURRENCY);
      } else {
        unpriced++;
      }
    }

    await this.db.orm.public.Holding.where({ accountId: id })
      .with((q) => keptAssetIds.length > 0 && q.where((h) => h.assetId.notIn(keptAssetIds)))
      .deleteAndCount();

    return { synced: result.balances.length, unpriced };
  }

  /** An on-chain wallet re-reads its chain; any other account re-prices its lines. */
  async refresh(userId: string, id: string): Promise<RefreshReport> {
    const account = await this.ownedAccount(userId, id);
    const meta = readConnectorMeta(account);
    if (account.type === 'crypto_wallet' && meta?.address) {
      const r = await this.sync(userId, id);
      // CoinGecko answers in euros, so nothing here comes back in another currency.
      return { refreshed: r.synced, unpriced: r.unpriced, foreignCurrency: 0 };
    }
    return this.refreshHoldingPrices(id);
  }

  /**
   * Adds a line resolved by ISIN.
   *
   * `guardReplay` (the API-key door) makes a retried call write nothing: a purchase is
   * fingerprinted by entry day, quantity, cost and fees, `occurrence` names the nth
   * identical one, and the account is brought to that many lines and no further. Without
   * `entryDate` there is nothing to count, so a second line of the security is refused.
   */
  async addHolding(
    userId: string,
    id: string,
    dto: AddHoldingDto,
    guardReplay = false,
    readsLines = true,
  ) {
    await writableAccount(this.db, userId, id);
    const asset = await this.resolveEtfAsset(userId, dto.isin).catch((err: unknown) => {
      throw this.asOutage(err);
    });
    // A key that may not read the lines hears back only what it sent, never how many match.
    const echo = (h: HoldingRow) => {
      const { id: lineId, accountId, assetId, quantity, costBasis, feesTotal, entryDate } = h;
      return readsLines
        ? h
        : { id: lineId, accountId, assetId, quantity, costBasis, feesTotal, entryDate };
    };
    if (guardReplay) {
      if (!readsLines && (dto.occurrence ?? 1) > 1) {
        throw new ForbiddenException(msg('holding.occurrenceNeedsRead'));
      }
      // Every refusal and no-op lands before any write.
      const held = await this.db.orm.public.Holding.where({ accountId: id, assetId: asset.id })
        .orderBy((h) => h.createdAt.asc())
        .all();
      if (!readsLines && !dto.entryDate) {
        // Asked of every call, held or not: asking only on a held security tells which are held.
        throw new BadRequestException(msg('holding.entryDayNeedsRead'));
      }
      if (held.length && !dto.entryDate) {
        const lines = held
          .map((h) => `${toDecimal(h.quantity).toString()} (${ymd(h.entryDate ?? h.createdAt)})`)
          .join(', ');
        throw new ConflictException(msgWith('holding.alreadyOnAccount', [dto.isin, lines]));
      }
      const wanted = holdingKey(dto.entryDate ?? '', dto.quantity, dto.costBasis, dto.feesTotal);
      const same = held.filter(
        (h) =>
          holdingKey(h.entryDate ? ymd(h.entryDate) : '', h.quantity, h.costBasis, h.feesTotal) ===
          wanted,
      );
      const rank = dto.occurrence ?? 1;
      if (same.length >= rank) return echo(same[rank - 1]!);
      if (same.length < rank - 1) {
        throw new ConflictException(
          msgWith('holding.occurrenceAhead', [String(rank), String(same.length)]),
        );
      }
    }
    await this.refuseLineBesideLots(id, asset.id);
    // The fund's own charge: the reader's value, else a best-effort fetch.
    const ter =
      dto.ter ?? (asset.ticker ? await this.etfComposition.fetchExpenseRatio(asset.ticker) : null);
    if (ter != null) {
      await this.db.orm.public.Asset.where({ id: asset.id }).updateAndCount({ ter: toBig(ter) });
    }

    const holding = await this.db.orm.public.Holding.create({
      accountId: id,
      assetId: asset.id,
      quantity: toBig(dto.quantity),
      costBasis: toBig(dto.costBasis ?? null),
      feesTotal: toBig(dto.feesTotal ?? null),
      entryDate: entryDay(dto.entryDate),
    });
    // The line exists: a missing first price is no reason to answer an error.
    try {
      await this.priceEtf(asset.id, asset.ticker);
    } catch (err) {
      if (!(err instanceof SourceUnavailableError)) throw err;
      this.logger.warn(`Holding ${holding.id} created without a first price: ${err.message}`);
    }
    return echo(holding);
  }

  /**
   * Repairs a held line. An absent key leaves its column alone; `null` clears `costBasis`,
   * `feesTotal`, `ter` and `entryDate`, and does nothing on `worthless`. The TER is the
   * fund's, so it is written on the asset and every line of that fund sees it.
   */
  async updateHolding(
    userId: string,
    accountId: string,
    holdingId: string,
    dto: PatchHoldingDto,
  ): Promise<Repair<HoldingRow>> {
    const holding = await this.ownedHolding(userId, accountId, holdingId);
    // A line of nothing is not a line; deleting it is the other route.
    if (dto.quantity !== undefined && new Decimal(dto.quantity).isZero()) {
      throw new BadRequestException(msg('holding.quantityZero'));
    }
    // Once lots exist they answer quantity and cost, so a typed value would land in a column
    // nothing reads. Fees only once a lot states one: imports often carry none.
    if (dto.quantity !== undefined || dto.costBasis !== undefined) {
      if (await this.hasLots(holding)) {
        throw new BadRequestException(
          msg(
            dto.quantity !== undefined ? 'holding.quantityFromLots' : 'holding.costBasisFromLots',
          ),
        );
      }
    }
    if (dto.feesTotal !== undefined && (await this.hasStatedFees(holding))) {
      throw new BadRequestException(msg('holding.feesFromLots'));
    }
    if (dto.ter !== undefined) {
      await this.db.orm.public.Asset.where({ id: holding.assetId }).updateAndCount({
        ter: toBig(dto.ter),
      });
    }
    // Re-saving the declaration keeps the date already stored.
    const worthlessAt =
      dto.worthless === true && !holding.worthlessAt
        ? await this.deathDayOf(holding.assetId)
        : dto.worthless === false
          ? null
          : undefined;
    const result = stillThere(
      await this.db.orm.public.Holding.where({ id: holding.id }).updateFirst({
        ...(dto.quantity !== undefined ? { quantity: toBig(dto.quantity) } : {}),
        ...(dto.costBasis !== undefined ? { costBasis: toBig(dto.costBasis) } : {}),
        ...(dto.feesTotal !== undefined ? { feesTotal: toBig(dto.feesTotal) } : {}),
        ...(worthlessAt !== undefined ? { worthlessAt } : {}),
        ...(dto.entryDate !== undefined ? { entryDate: entryDay(dto.entryDate) } : {}),
      }),
      'holding.notFound',
    );
    // The earlier of the history's start before and after: both ranges changed.
    const before = historyStartOf(holding);
    const after = historyStartOf(result);
    return { result, from: before < after ? before : after };
  }

  /** Deletes a held line; its asset and its lots stay, so entering it again restores both. */
  async removeHolding(
    userId: string,
    accountId: string,
    holdingId: string,
  ): Promise<Repair<{ ok: true }>> {
    const holding = await this.ownedHolding(userId, accountId, holdingId);
    stillThere(
      await this.db.orm.public.Holding.where({ id: holding.id }).deleteFirst(),
      'holding.notFound',
    );
    return { result: { ok: true }, from: historyStartOf(holding) };
  }

  /**
   * Delete an order its line no longer holds. Only those: an order still on a line is
   * deleted through the line, where deleting a buy is checked against the line's sells.
   */
  async removeOrphanLot(
    userId: string,
    accountId: string,
    lotId: string,
  ): Promise<Repair<{ ok: true }>> {
    await writableAccount(this.db, userId, accountId);
    const lot = await this.db.orm.public.Trade.where({ id: lotId, accountId, userId })
      .select('id', 'date', 'assetId')
      .first();
    if (!lot) throw new NotFoundException(msg('lot.notFound'));
    const line =
      lot.assetId &&
      (await this.db.orm.public.Holding.where({ accountId, assetId: lot.assetId })
        .select('id')
        .first());
    if (line) throw new BadRequestException(msg('lot.stillOnALine'));
    stillThere(await this.db.orm.public.Trade.where({ id: lot.id }).deleteFirst(), 'lot.notFound');
    return { result: { ok: true }, from: startOfUtcDay(lot.date) };
  }

  /**
   * What the buy orders of an account add up to, an estimate the reader corrects and never
   * written anywhere. Too high when a sale's proceeds were reinvested inside the plan, too
   * low when money was paid in and not invested or through orders not held here. Orders in
   * another currency are counted apart: nothing converts.
   */
  async contributionEstimate(userId: string, accountId: string): Promise<ContributionEstimate> {
    await this.ownedAccount(userId, accountId);
    const orders = await this.db.orm.public.Trade.where({ accountId, side: 'buy' })
      .orderBy(LOT_WALK)
      .select('date', 'amount', 'currency')
      .all();
    const counted = orders.filter((it) => isValuationCurrency(it.currency));
    return {
      amountEur: counted
        .reduce((total, it) => total.plus(toDecimal(it.amount)), new Decimal(0))
        .toFixed(2),
      orders: counted.length,
      otherCurrencyOrders: orders.length - counted.length,
      from: counted[0] ? ymd(counted[0].date) : null,
      to: counted.at(-1) ? ymd(counted.at(-1)!.date) : null,
    };
  }

  /** The dated balances of one account, newest first. */
  async listBalances(userId: string, accountId: string) {
    await this.ownedAccount(userId, accountId);
    return this.db.orm.public.ManualBalance.where({ accountId })
      .orderBy((b) => b.date.desc())
      .select('id', 'date', 'balance', 'currency')
      .all();
  }

  /**
   * Repairs a balance's amount, date or `changeKind`. Moving it onto a day that already has
   * one is refused, never merged, so no figure the reader did not name is lost.
   * `changeKind` moves no figure, so it alone recomputes nothing.
   */
  async updateBalance(
    userId: string,
    accountId: string,
    balanceId: string,
    dto: PatchBalanceDto,
  ): Promise<Restatement<ManualBalanceRow>> {
    const balance = await this.ownedBalance(userId, accountId, balanceId);
    const before = dto.date !== undefined ? await this.predecessors(accountId) : null;
    const day = dto.date !== undefined ? startOfUtcDay(new Date(dto.date)) : undefined;
    if (day !== undefined && day.getTime() !== balance.date.getTime()) {
      const taken = await this.db.orm.public.ManualBalance.where({ accountId, date: day })
        .select('id')
        .first();
      if (taken) throw new ConflictException(msg('balance.dateTaken'));
    }
    const result = stillThere(
      await this.db.orm.public.ManualBalance.where({ id: balance.id }).updateFirst({
        ...(dto.balance !== undefined ? { balance: toBig(dto.balance) } : {}),
        ...(dto.changeKind !== undefined ? { changeKind: dto.changeKind } : {}),
        ...(day !== undefined ? { date: day } : {}),
      }),
      'balance.notFound',
    );
    // A word given in the same request is the reader's, about the step as it now stands.
    if (before)
      await this.forgetRepairedSteps(
        accountId,
        before,
        dto.changeKind !== undefined ? balance.id : undefined,
      );
    // A balance lasts until the next one: stale from the earlier of its old and new days.
    const moved = dto.balance !== undefined || dto.date !== undefined;
    const from = !moved ? null : balance.date < result.date ? balance.date : result.date;
    return { result, from };
  }

  /** Deletes one dated balance; the value falls back to the next most recent one. */
  async removeBalance(
    userId: string,
    accountId: string,
    balanceId: string,
  ): Promise<Repair<{ ok: true }>> {
    const balance = await this.ownedBalance(userId, accountId, balanceId);
    const before = await this.predecessors(accountId);
    stillThere(
      await this.db.orm.public.ManualBalance.where({ id: balance.id }).deleteFirst(),
      'balance.notFound',
    );
    await this.forgetRepairedSteps(accountId, before);
    return { result: { ok: true }, from: balance.date };
  }

  /** Adds a crypto line by ticker, for any coin quoted as `<SYMBOL>-EUR`. */
  async addCryptoHolding(userId: string, id: string, dto: AddCryptoHoldingDto) {
    await writableAccount(this.db, userId, id);
    const symbol = dto.symbol.trim().toUpperCase();
    // An outage is raised as one rather than blamed on the reader's ticker.
    const quote = await this.etfPrice.getQuote(`${symbol}-EUR`).catch((err: unknown) => {
      throw this.asOutage(err);
    });
    if (!quote) {
      throw new BadRequestException(msgWith('asset.unknownCryptoTicker', symbol));
    }
    const asset = await this.upsertCryptoAsset(userId, symbol, symbol);
    await this.refuseLineBesideLots(id, asset.id);
    const holding = await this.db.orm.public.Holding.create({
      accountId: id,
      assetId: asset.id,
      quantity: toBig(dto.quantity),
      costBasis: toBig(dto.costBasis ?? null),
      entryDate: entryDay(dto.entryDate),
    });
    await this.upsertDailyPrice(asset.id, utcToday(), quote.price, quote.currency);
    return holding;
  }

  /**
   * Re-prices the lines of one account. One source down leaves the other's lines priced
   * and counts its own as `unpriced`; when nothing could be priced, the call is a 503.
   */
  private async refreshHoldingPrices(accountId: string): Promise<RefreshReport> {
    const holdings = await this.db.orm.public.Holding.where({ accountId }).include('asset').all();
    let refreshed = 0;
    let unpriced = 0;
    let foreignCurrency = 0;
    let outage: SourceUnavailableError | null = null;

    // One CoinGecko call for every crypto line it knows.
    const cryptoHoldings = holdings.filter((h) => h.asset.kind === 'crypto' && h.asset.coingeckoId);
    if (cryptoHoldings.length > 0) {
      let prices: Record<string, number> = {};
      try {
        prices = await this.price.getCryptoPricesEur(
          cryptoHoldings.map((h) => h.asset.coingeckoId!),
        );
      } catch (err) {
        if (!(err instanceof SourceUnavailableError)) throw err;
        outage = err;
        this.logger.warn(`Account ${accountId}: crypto lines kept their price: ${err.message}`);
      }
      const today = utcToday();
      for (const h of cryptoHoldings) {
        const price = prices[h.asset.coingeckoId!];
        if (price === undefined) {
          unpriced++;
          continue;
        }
        await this.upsertDailyPrice(h.asset.id, today, price, VALUATION_CURRENCY);
        refreshed++;
      }
    }

    for (const h of holdings) {
      const yahooSymbol = ['etf', 'stock', 'fund'].includes(h.asset.kind)
        ? h.asset.ticker
        : // Crypto added by ticker (no CoinGecko id) is priced via Yahoo `<TICKER>-EUR`.
          h.asset.kind === 'crypto' && !h.asset.coingeckoId && !h.asset.contract && h.asset.ticker
          ? `${h.asset.ticker}-EUR`
          : null;
      if (!yahooSymbol) continue;
      // Down for one line is down for the next: asking again only makes the reader wait again.
      if (outage?.source === YAHOO) {
        unpriced++;
        continue;
      }
      try {
        const currency = await this.priceEtf(h.asset.id, yahooSymbol);
        if (currency === null) unpriced++;
        else if (isValuationCurrency(currency)) refreshed++;
        else {
          foreignCurrency++;
          this.logger.warn(
            `Account ${accountId}: ${yahooSymbol} is quoted in ${currency}, which no total reads`,
          );
        }
      } catch (err) {
        if (!(err instanceof SourceUnavailableError)) throw err;
        outage = err;
        unpriced++;
        this.logger.warn(`Account ${accountId}: ${yahooSymbol} kept its price: ${err.message}`);
        continue;
      }
      // Backfill a missing TER, best-effort.
      if (
        ['etf', 'stock', 'fund'].includes(h.asset.kind) &&
        h.asset.ticker &&
        h.asset.ter == null
      ) {
        const ter = await this.etfComposition.fetchExpenseRatio(h.asset.ticker);
        if (ter != null)
          await this.db.orm.public.Asset.where({ id: h.asset.id }).updateAndCount({
            ter: toBig(ter),
          });
      }
    }

    if (refreshed === 0 && outage) throw this.asOutage(outage);
    return { refreshed, unpriced, foreignCurrency };
  }

  /** A source that did not answer becomes a 503 naming it; anything else passes through. */
  private asOutage(err: unknown): unknown {
    if (err instanceof SourceUnavailableError) {
      return new ServiceUnavailableException(msgWith('source.unavailable', err.source));
    }
    return err;
  }

  private async resolveEtfAsset(userId: string, isin: string) {
    const clean = isin.trim().toUpperCase();
    const existing = await this.db.orm.public.Asset.where({ userId, isin: clean }).first();
    if (existing) return existing;
    const resolved = await this.openFigi.resolveIsin(clean);
    const forced = await this.db.orm.public.AppSetting.where({
      key: forcedSymbolKey(clean),
    }).first();
    return this.db.orm.public.Asset.create({
      userId,
      kind: 'etf',
      isin: clean,
      ticker: forced ? forced.value || null : resolved.yahooSymbol,
      name: resolved.name,
      currency: VALUATION_CURRENCY,
    });
  }

  /**
   * Stores today's price and answers its currency, or null without a quote: a quote in
   * another currency is stored but read by no total, and the caller must tell them apart.
   */
  private async priceEtf(assetId: string, yahooSymbol: string | null): Promise<string | null> {
    if (!yahooSymbol) return null;
    const quote = await this.etfPrice.getQuote(yahooSymbol);
    if (!quote) return null;
    const today = utcToday();
    await this.upsertDailyPrice(assetId, today, quote.price, quote.currency);
    return quote.currency;
  }

  private async upsertCryptoAsset(
    userId: string,
    symbol: string,
    name: string,
    coingeckoId?: string,
  ) {
    const existing = await this.db.orm.public.Asset.where(
      coingeckoId
        ? { userId, coingeckoId }
        : { userId, kind: 'crypto', ticker: symbol, contract: null },
    ).first();
    if (existing) return existing;
    // A coin typed by ticker gains the chain's id rather than a twin, keeping its past.
    if (coingeckoId) {
      const typed = await this.db.orm.public.Asset.where({
        userId,
        kind: 'crypto',
        ticker: symbol,
        coingeckoId: null,
        contract: null,
      }).updateFirst({ coingeckoId });
      if (typed) return typed;
    }
    return this.db.orm.public.Asset.create({
      userId,
      kind: 'crypto',
      ticker: symbol,
      name,
      coingeckoId: coingeckoId ?? null,
      currency: VALUATION_CURRENCY,
    });
  }

  /**
   * A chain token, found by its contract and never by its symbol, which its contract chose:
   * a token anyone sent to the address calling itself BTC is not the reader's bitcoin.
   */
  private async upsertTokenAsset(
    userId: string,
    accountId: string,
    contract: string,
    bal: { symbol: string; name: string },
  ) {
    const existing = await this.db.orm.public.Asset.where({ userId, contract }).first();
    // A typed line becomes this token's only on its ticker's known contract, never on a symbol alone.
    const filed =
      Object.hasOwn(KNOWN_TOKEN_CONTRACTS, bal.symbol) &&
      contract === `ETH:${KNOWN_TOKEN_CONTRACTS[bal.symbol]}` &&
      (await this.db.orm.public.Holding.where({ accountId })
        .where((h) =>
          h.asset.some({ kind: 'crypto', ticker: bal.symbol, coingeckoId: null, contract: null }),
        )
        .select('assetId')
        .first());
    const elsewhere =
      !existing &&
      filed &&
      (await this.db.orm.public.Holding.where({ assetId: filed.assetId })
        .where((h) => h.accountId.neq(accountId))
        .select('id')
        .first());
    if (!existing && filed && !elsewhere) {
      const claimed = await this.db.orm.public.Asset.where({ id: filed.assetId }).updateFirst({
        contract,
      });
      if (claimed) return claimed;
    }
    const asset =
      existing ??
      (await this.db.orm.public.Asset.create({
        userId,
        kind: 'crypto',
        ticker: clip(bal.symbol, TOKEN_TEXT_MAX),
        name: clip(bal.name, TOKEN_TEXT_MAX),
        contract,
        currency: VALUATION_CURRENCY,
      }));
    if (filed) {
      // Only this wallet's line and lots move, and the price history follows or it reads unpriced.
      const moved = { accountId, assetId: filed.assetId };
      await this.db.orm.public.Holding.where(moved).updateAndCount({ assetId: asset.id });
      await this.db.orm.public.Trade.where(moved).updateAndCount({ assetId: asset.id });
      const prices = await this.db.orm.public.PriceHistory.where({ assetId: filed.assetId })
        .select('date', 'price', 'currency')
        .all();
      await this.db.orm.public.PriceHistory.createAndCount(
        prices.map((p) => ({ ...p, assetId: asset.id })),
        { onConflict: 'skip' },
      );
    }
    return asset;
  }

  /** Orders are kept by account and security, so a second line would read all of them too. */
  private async refuseLineBesideLots(accountId: string, assetId: string) {
    if (await this.hasLots({ accountId, assetId })) {
      throw new ConflictException(msg('holding.lineHasLots'));
    }
  }

  /** Whether this line carries a lot, which makes its quantity the lots' rather than typed. */
  private async hasLots(holding: { accountId: string; assetId: string }): Promise<boolean> {
    const found = await this.db.orm.public.Trade.where({
      accountId: holding.accountId,
      assetId: holding.assetId,
    })
      .select('id')
      .first();
    return found !== null;
  }

  /** Whether a lot of this line states a fee; a null fee says nothing about the order. */
  private async hasStatedFees(holding: { accountId: string; assetId: string }): Promise<boolean> {
    const found = await this.db.orm.public.Trade.where({
      accountId: holding.accountId,
      assetId: holding.assetId,
    })
      .where((t) => t.fee.isNotNull())
      .select('id')
      .first();
    return found !== null;
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.db.orm.public.Account.where({ id, userId }).first();
    if (!account) throw new NotFoundException(msg('account.notFound'));
    return account;
  }

  /** A held line, checked on both identifiers of its path: that account, that reader. */
  private async ownedHolding(userId: string, accountId: string, holdingId: string) {
    const holding = await this.db.orm.public.Holding.where({ id: holdingId, accountId })
      .where((h) => h.account.some({ userId }))
      // The dates say where the line's history begins, which a repair invalidates.
      .select('id', 'accountId', 'assetId', 'worthlessAt', 'entryDate', 'createdAt')
      .include('account', (a) => a.select('archivedAt'))
      .first();
    if (!holding?.account) throw new NotFoundException(msg('holding.notFound'));
    refuseArchived(holding.account);
    return holding;
  }

  /**
   * The day a line stopped being worth anything: its last quote in any currency, since a
   * source stops answering when trading stops, or today when it never had one.
   */
  private async deathDayOf(assetId: string): Promise<Date> {
    // One row off the leading edge of the unique index, not a max over the series.
    const last = await this.db.orm.public.PriceHistory.where({ assetId })
      .orderBy((p) => p.date.desc())
      .select('date')
      .first();
    return last?.date ?? utcToday();
  }

  /** Each balance of the account against the one before it, where the step it closes starts. */
  private async predecessors(accountId: string): Promise<Map<string, string | null>> {
    const rows = await this.db.orm.public.ManualBalance.where({ accountId })
      .orderBy((b) => b.date.asc())
      .select('id')
      .all();
    return new Map(rows.map((r, i) => [r.id, rows[i - 1]?.id ?? null]));
  }

  /**
   * A `changeKind` qualifies the step from the balance before, so one that an insertion, a
   * deletion or a new date paired with another balance no longer says anything true.
   */
  private async forgetRepairedSteps(
    accountId: string,
    before: Map<string, string | null>,
    keep?: string,
  ): Promise<void> {
    const stale = [...(await this.predecessors(accountId))]
      .filter(([id, previous]) => id !== keep && before.has(id) && before.get(id) !== previous)
      .map(([id]) => id);
    if (stale.length) {
      await this.db.orm.public.ManualBalance.where((b) => b.id.in(stale)).updateAndCount({
        changeKind: null,
      });
    }
  }

  /** A dated balance, checked on both identifiers of its path, like a held line. */
  private async ownedBalance(userId: string, accountId: string, balanceId: string) {
    const balance = await this.db.orm.public.ManualBalance.where({ id: balanceId, accountId })
      .where((b) => b.account.some({ userId }))
      .select('id', 'date')
      .include('account', (a) => a.select('archivedAt'))
      .first();
    if (!balance?.account) throw new NotFoundException(msg('balance.notFound'));
    refuseArchived(balance.account);
    return balance;
  }

  /**
   * The stored key for a provider, or undefined. A row that does not open (a dump restored
   * under another SECRET_ENCRYPTION_KEY) is a 400 naming it, not a bare 500.
   */
  private async userKey(userId: string, provider: string): Promise<string | undefined> {
    const cred = await this.db.orm.public.Credential.where({ userId, provider }).first();
    if (!cred) return undefined;
    try {
      return this.secrets.decrypt(cred, secretContext.credential(userId, provider));
    } catch {
      throw new BadRequestException(msg('credential.unreadable'));
    }
  }

  /**
   * Stores today's price, and files its currency on the asset: the quote is the only place
   * that currency is known, and every daily quote goes through here.
   */
  private async upsertDailyPrice(
    assetId: string,
    date: Date,
    price: number,
    currency: string,
  ): Promise<void> {
    await this.db.orm.public.PriceHistory.upsert({
      create: { assetId, date, price: toBig(price), currency },
      update: { price: toBig(price) },
      conflictOn: ['assetId', 'date', 'currency'],
    });
    await this.db.orm.public.Asset.where({ id: assetId })
      .where((a) => a.currency.neq(currency))
      .updateAndCount({ currency });
  }
}
