import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { isRealDay, normalizeBic, normalizeIban, openingDateAllowsFuture } from '@badlen/shared';
import { Prisma, type Account } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { readLots } from '../common/lot-quantity';
import { compositeKey } from '../common/composite-key';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { BtcService } from '../integrations/btc.service';
import { EthService } from '../integrations/eth.service';
import { PriceService } from '../integrations/price.service';
import { OpenFigiService } from '../integrations/openfigi.service';
import { EtfPriceService } from '../integrations/etf-price.service';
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
import { msg, msgWith } from '../common/errors';
import { forcedSymbolKey } from '../settings/settings.service';
import { VALUATION_CURRENCY, isValuationCurrency } from '../common/valuation-currency';
import { bankSessionsOf, closeBankSessions } from '../bank-sync/close-sessions';

/** An account as a route answers it: the connector's identifiers stay on the server. */
const shown = ({ connectorMeta: _, ...account }: Account): Omit<Account, 'connectorMeta'> =>
  account;

/**
 * A stated entry date, as the column keeps it: UTC midnight, or null.
 *
 * The value arrives as `YYYY-MM-DD` and is anchored on the UTC day, like every other
 * date this application compares: the reconstruction walks price dates stored at UTC
 * midnight, and an entry date parsed in local time would land an hour off and silently
 * include or exclude the day the reader named.
 */
function entryDay(value: string | null | undefined): Date | null {
  return value ? startOfUtcDay(new Date(`${value}T00:00:00.000Z`)) : null;
}

/**
 * Fingerprint of one entry lot, on the terms the restore fingerprints a trade with: the
 * figures go through Decimal, so a quantity typed `12.5` and read back from its column as
 * `12.500000000000000000` is one purchase and not two. The account and the security are
 * the query's own filter, so they are not in the key.
 */
function holdingKey(
  day: string,
  ...amounts: (Prisma.Decimal | string | null | undefined)[]
): string {
  return compositeKey(
    day,
    ...amounts.map((a) => (a == null ? '' : new Decimal(a.toString()).toString())),
  );
}

/**
 * A repair, and the day the stored history has to be recomputed from.
 *
 * A route that corrects a line and leaves the stored history as it was taken leaves a
 * balance corrected on 15 January with the point of 20 January still computed from the
 * wrong figure. Correcting an error means the error is
 * corrected, everywhere it was used, which needs one thing the caller cannot work out
 * on its own: the earliest day the repair changed. A balance moved from one day to
 * another changed both, so it is the earlier of the two; a held line changed every day
 * it was drawn on, which begins where its rebuilt history begins.
 *
 * `result` is what the route answers, unchanged: the day travels beside it and never
 * inside it.
 */
export interface Repair<T> {
  result: T;
  from: Date;
}

/**
 * A repair that may have moved nothing the stored history was computed from.
 *
 * `from` is then null and the caller recomputes nothing. Saying that a step between two
 * typed balances was interest is such a repair: it states what a difference was made of
 * and moves neither of the two figures, so every stored point is exactly as true
 * afterwards as before, and rewriting the history would be seconds of work to arrive at
 * the numbers already there. On a gesture the surface offers as one click, those seconds
 * are the difference between a label and a wait.
 *
 * Apart from `Repair` above rather than replacing it, so the routes that always
 * invalidate a day keep saying so in their own type and only the route that may not
 * hands its caller something to check.
 */
export interface Restatement<T> {
  result: T;
  from: Date | null;
}

/** Where the rebuilt history of one line begins, which is what a repair to it invalidates. */
function historyStartOf(holding: { entryDate: Date | null; createdAt: Date }): Date {
  return startOfUtcDay(holding.entryDate ?? holding.createdAt);
}

/** What one refresh did, told in three outcomes that must not be confused. */
export interface RefreshReport {
  /** Lines that now carry a fresh price a total can actually read. */
  refreshed: number;
  /** Lines that kept whatever price they already had, if any. */
  unpriced: number;
  /**
   * Lines whose fresh quote came back in another currency. The price is stored and
   * correct; no total reads it, because nothing here converts money.
   */
  foreignCurrency: number;
}

/**
 * What the buy orders of one account add up to, offered as a starting point to a reader
 * stating what they have paid into it. Never a computed answer to that question: see
 * `contributionEstimate` for the two directions it is wrong in.
 *
 * The count and the span travel with the sum on purpose. A figure alone would read as a
 * total; "24 orders, from August 2023 to May 2026" is a figure a reader can weigh against
 * the plan they actually opened, and the plan opened in 2019 is exactly the case where
 * they will see the estimate is short.
 */
export interface ContributionEstimate {
  /** What the counted orders add up to, in euros, `"0.00"` when there are none. */
  amountEur: string;
  /** How many orders that sum is made of. */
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
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
    private readonly btc: BtcService,
    private readonly eth: EthService,
    private readonly price: PriceService,
    private readonly openFigi: OpenFigiService,
    private readonly etfPrice: EtfPriceService,
    private readonly etfComposition: EtfCompositionService,
  ) {}

  async create(userId: string, dto: CreateAccountDto) {
    // Accepting an account currency other than the one every total is expressed in means
    // storing it, copying it onto every dated balance of the account, and then reading it
    // nowhere: a balance of 10 000 filed as dollars is added to the net worth as
    // 10 000 euros. That is a wrong figure and not a missing one, so the field is
    // refused at the door rather than honoured in name only. Converting it needs an
    // exchange-rate source this build does not have.
    const currency = dto.currency?.trim().toUpperCase() ?? VALUATION_CURRENCY;
    if (!isValuationCurrency(currency)) {
      throw new BadRequestException(msgWith('account.currencyNotConverted', currency));
    }

    // The date the reader typed is checked here, before anything is written, because the
    // screens that ask for it send it WITH the creation: refused after the row existed, a
    // mistyped year left a nameless half-account behind and a second attempt left another.
    if (dto.openedAt) this.refuseADayThisDateCannotHave(dto.type, dto.openedAt);

    let connectorMeta: CryptoMeta | undefined;
    // A crypto wallet may be on-chain (chain + address, auto-synced) or manual (a
    // ticker holding priced via Yahoo). Only require both when either is provided.
    if (dto.type === 'crypto_wallet' && (dto.chain || dto.address)) {
      if (!dto.chain || !dto.address) {
        throw new BadRequestException(msg('account.cryptoNeedsAddress'));
      }
      connectorMeta = { chain: dto.chain, address: dto.address.trim() };
      await this.refuseAddress(userId, connectorMeta);
    }

    const account = await this.prisma.account.create({
      data: {
        userId,
        name: dto.name,
        type: dto.type,
        institution: dto.institution,
        currency,
        ...(dto.openedAt ? { openedAt: new Date(dto.openedAt) } : {}),
        // Only on a passbook: the column names a regulated savings product, and on any
        // other type it would be a fact about a thing this account is not.
        ...(dto.type === 'savings' && dto.savingsProduct
          ? { savingsProduct: dto.savingsProduct }
          : {}),
        syncMode: connectorMeta ? 'connector' : 'manual',
        connectorMeta: connectorMeta ? toJson(connectorMeta) : undefined,
      },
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
    const linked = await this.prisma.account.update({
      where: { id },
      data: { syncMode: 'connector', connectorMeta: toJson(meta) },
    });
    await this.firstRead(userId, id);
    return shown(linked);
  }

  /** Back to lines typed by hand, holding what the last read found. Nothing is deleted. */
  async unlinkAddress(userId: string, id: string) {
    const account = await this.ownedAccount(userId, id);
    if (!readConnectorMeta(account)) {
      throw new BadRequestException(msg('account.notSyncableWallet'));
    }
    const manual = await this.prisma.account.update({
      where: { id },
      data: { syncMode: 'manual', connectorMeta: Prisma.DbNull },
    });
    return shown(manual);
  }

  /** An address of the wrong shape, or one another wallet of this reader already reads. */
  private async refuseAddress(userId: string, meta: CryptoMeta, exceptId?: string) {
    refuseMalformedAddress(meta.chain, meta.address);
    // Two wallets reading one address would count its coins twice in the net worth.
    const wallets = await this.prisma.account.findMany({
      where: { userId, type: 'crypto_wallet', ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { name: true, connectorMeta: true },
    });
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
   * The two things this column cannot hold: a day that is not one, and, where this kind
   * of date has no tomorrow, a day ahead.
   *
   * TOGETHER, and at this one level. Which kinds have a tomorrow is
   * `openingDateAllowsFuture`, the same table that names the word this date goes by, so a
   * type added later inherits both answers at once; whether the day exists at all is
   * `isRealDay` beside it. Both are here as well as on the screens because every door
   * writes the same column: the future rule lived on the route while the day-exists rule
   * lived on one card, so `29/02/2026` came in through the property dialog, rolled to the
   * first of March and started the schedule a month after the day the reader typed. Two
   * rules on one column at two different levels is the fault this whole area keeps
   * closing.
   *
   * ONE DAY OF TOLERANCE, and it is the whole point of this line. "The future" is a
   * statement about the READER's calendar and not the server's: local offsets run from
   * UTC-12 to UTC+14, so a reader's own day is at most one day ahead of the UTC day,
   * Paris at 00h30 is already the 7th where Greenwich is still the 6th. Accepting up to
   * `utcToday + 1` therefore cannot refuse a day the reader calls today or past, and it
   * needs no offset in the body, no client clock to trust and no second definition of
   * today. The cost is deliberate and the smaller one: a reader far west of Greenwich can
   * date up to two of their own days ahead, where the tight comparison refused a day they
   * were living in. The cards keep their stricter local-calendar refusal, so the two
   * doors can only disagree in the direction that costs nothing.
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
      ...rest
    } = dto;
    // The second identifier this route accepts, in the body rather than the path: the
    // property a loan finances. It is a plain column, not a foreign key, so nothing
    // downstream would have refused somebody else's account id; the loan would simply
    // have carried a reference into another reader's data forever. Empty string unlinks.
    if (linkedAccountId) await this.ownedAccount(userId, linkedAccountId);
    const account = await this.prisma.account.update({
      where: { id },
      data: {
        ...rest,
        ...(linkedAccountId !== undefined ? { linkedAccountId: linkedAccountId || null } : {}),
        ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
        ...(archivedAt ? { archivedAt: new Date(`${archivedAt}T00:00:00.000Z`) } : {}),
        ...(openedAt !== undefined ? { openedAt: openedAt ? new Date(openedAt) : null } : {}),
        // Empty string clears the text field.
        ...(realEstateKind !== undefined ? { realEstateKind: realEstateKind || null } : {}),
        ...(savingsProduct !== undefined ? { savingsProduct: savingsProduct || null } : {}),
        ...(address !== undefined ? { address: address || null } : {}),
        // The bank identifiers, stored the one way they are compared: upper case, no
        // separators. A reader types an IBAN the way their bank prints it, in groups of
        // four, and two rows differing only in where the spaces fell would be two
        // different strings for one account. The screen puts the groups back to read it.
        ...(iban !== undefined ? { iban: iban ? normalizeIban(iban) : null } : {}),
        ...(bic !== undefined ? { bic: bic ? normalizeBic(bic) : null } : {}),
        // The stated total of payments and the day it was stated, written together and
        // cleared together: a date without a figure would be the age of nothing, and a
        // figure without a date would read as fresh forever. The date is `now` rather
        // than anything the caller sends, because what is known is when the reader said
        // it and not what day their total stops at.
        ...(contributions !== undefined
          ? {
              contributionsEur: contributions || null,
              contributionsStatedAt: contributions ? new Date() : null,
            }
          : {}),
        // What the reader says the platform takes for holding the account. Cleared by an
        // empty string like every other clearable field here, and cleared to null rather
        // than to zero on purpose: the fees page reads null as "not told" and counts it
        // among the accounts it cannot answer for, where a zero would have it state that
        // this platform charges nothing.
        //
        // No date beside them, unlike the stated contributions above. A versement total is
        // a figure arrested at a day and ages; a tariff is what the platform charges until
        // it changes, and stamping it would put an age on the wrong thing, the reader
        // would read "declared in January" as "January's fees" rather than as their fees.
        // One unit at a time: a figure in one clears the other.
        ...(platformFeeAnnual !== undefined
          ? {
              platformFeeAnnual: platformFeeAnnual || null,
              ...(platformFeeAnnual ? { platformFeeAnnualPct: null } : {}),
            }
          : {}),
        ...(platformFeeAnnualPct !== undefined
          ? {
              platformFeeAnnualPct: platformFeeAnnualPct || null,
              ...(platformFeeAnnualPct ? { platformFeeAnnual: null } : {}),
            }
          : {}),
        // The rates this account's gains are estimated at. Cleared to null by an empty
        // string, exactly like the two above, and null here is load-bearing in the same
        // way: it means "the ordinary case", so the screens fall back on the shipped
        // defaults (packages/shared/src/tax.ts). A zero would be a rate of nothing, which
        // is a real answer for a reader under the annual allowance and must stay theirs to
        // give rather than something a cleared field says for them.
        //
        // Three independent columns and no date beside them, unlike the stated
        // contributions: a rate is what is owed until the law changes, not a total
        // arrested at a day, and stamping it would put an age on the wrong thing.
        ...(taxSocialPct !== undefined ? { taxSocialPct: taxSocialPct || null } : {}),
        ...(taxIncomePct !== undefined ? { taxIncomePct: taxIncomePct || null } : {}),
        ...(taxMaturedIncomePct !== undefined
          ? { taxMaturedIncomePct: taxMaturedIncomePct || null }
          : {}),
        ...(details !== undefined ? { details: details as Prisma.InputJsonValue } : {}),
      },
    });
    return shown(account);
  }

  async remove(userId: string, id: string): Promise<void> {
    const account = await this.ownedAccount(userId, id);
    await this.prisma.account.delete({ where: { id } });
    // The bank keeps a consent until told otherwise, unless another account still reads it.
    const kept = bankSessionsOf(await this.prisma.account.findMany({ where: { userId } }));
    const gone = [...bankSessionsOf([account])].filter((s) => !kept.has(s));
    await closeBankSessions(this.prisma, this.secrets, userId, gone);
  }

  async addBalance(userId: string, id: string, dto: AddBalanceDto) {
    const account = await this.ownedAccount(userId, id);
    const date = dto.date ? new Date(dto.date) : new Date();
    const day = startOfUtcDay(date);
    return this.prisma.manualBalance.upsert({
      where: { accountId_date: { accountId: id, date: day } },
      create: { accountId: id, date: day, balance: dto.balance, currency: account.currency },
      update: { balance: dto.balance },
    });
  }

  /**
   * Refresh a crypto wallet account: fetch on-chain balances, upsert assets/holdings/prices.
   *
   * The chain and the price source fail apart: no chain means no quantities and
   * nothing to write, so it is a 503 naming the explorer; no CoinGecko means the
   * quantities are still right and get written, and `unpriced` counts the lines
   * that kept whatever price they already had.
   */
  async sync(userId: string, id: string): Promise<{ synced: number; unpriced: number }> {
    const account = await this.ownedAccount(userId, id);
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
      const [existingHolding, ...twins] = await this.prisma.holding.findMany({
        where: { accountId: id, assetId: asset.id },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (existingHolding) {
        await this.prisma.holding.update({
          where: { id: existingHolding.id },
          data: { quantity: bal.quantity },
        });
        if (twins.length) {
          await this.prisma.holding.deleteMany({ where: { id: { in: twins.map((h) => h.id) } } });
        }
      } else {
        await this.prisma.holding.create({
          data: { accountId: id, assetId: asset.id, quantity: bal.quantity },
        });
      }

      const price = bal.coingeckoId ? prices[bal.coingeckoId] : undefined;
      if (price !== undefined) {
        await this.upsertDailyPrice(asset.id, today, price, VALUATION_CURRENCY);
      } else {
        unpriced++;
      }
    }

    // Drop holdings for assets no longer held on this account.
    await this.prisma.holding.deleteMany({
      where: { accountId: id, assetId: { notIn: keptAssetIds.length ? keptAssetIds : ['none'] } },
    });

    return { synced: result.balances.length, unpriced };
  }

  /**
   * Dispatch a refresh: on-chain wallets (with a stored address) re-sync from the chain;
   * every other account (exchange crypto, PEA/CTO/AV) just re-prices its manual holdings.
   */
  async refresh(userId: string, id: string): Promise<RefreshReport> {
    const account = await this.ownedAccount(userId, id);
    const meta = readConnectorMeta(account);
    if (account.type === 'crypto_wallet' && meta?.address) {
      const r = await this.sync(userId, id);
      // The chain path prices everything through CoinGecko, which is asked for euros
      // and answers in euros, so no line of it can come back quoted elsewhere.
      return { refreshed: r.synced, unpriced: r.unpriced, foreignCurrency: 0 };
    }
    return this.refreshHoldingPrices(id);
  }

  /**
   * Add an ETF/stock line to an investment account, resolving its price by ISIN.
   *
   * Two lines of one fund on one account are an ordinary portfolio, so the app's own
   * route creates a second one on demand. Behind an API key nobody is looking at the
   * account, and the same call arriving twice after a dropped connection used to be
   * written twice: four of them turned one measured portfolio into more than twice its
   * declared worth on screen.
   * `guardReplay` is how that door closes it, and it closes it the way the restore does
   * for lots and the import does for operations, by counting rather than by refusing.
   *
   * A purchase is named by its entry day, its quantity, what it cost and the fees paid on
   * it, plus `occurrence` for the reader who really did buy the same thing twice on one
   * day. The account is then brought to as many lines of that fingerprint as the call
   * claims and no further, so the first call writes the purchase and every repeat of it
   * writes nothing and answers with the line already there.
   *
   * Without `entryDate` there is no fingerprint to count, only the security, and the two
   * cases are indistinguishable again: that call alone is still refused, naming what the
   * account holds.
   */
  async addHolding(
    userId: string,
    id: string,
    dto: AddHoldingDto,
    guardReplay = false,
    readsLines = true,
  ) {
    await this.ownedAccount(userId, id);
    const asset = await this.resolveEtfAsset(userId, dto.isin).catch((err: unknown) => {
      throw this.asOutage(err);
    });
    if (guardReplay) {
      // Every refusal and every no-op below lands before the TER write and the create,
      // so a call that writes no line writes nothing at all.
      const held = await this.prisma.holding.findMany({
        where: { accountId: id, assetId: asset.id },
        orderBy: { createdAt: 'asc' },
      });
      if (held.length && !dto.entryDate) {
        if (!readsLines) {
          throw new ConflictException(msgWith('holding.alreadyOnAccountAskDay', dto.isin));
        }
        const lines = held
          .map((h) => `${h.quantity} (${ymd(h.entryDate ?? h.createdAt)})`)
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
      if (same.length >= rank) {
        const {
          id: lineId,
          accountId,
          assetId,
          quantity,
          costBasis,
          feesTotal,
          entryDate,
        } = same[rank - 1]!;
        // A key that may not read the lines hears back only what it sent.
        return readsLines
          ? same[rank - 1]
          : { id: lineId, accountId, assetId, quantity, costBasis, feesTotal, entryDate };
      }
      if (same.length < rank - 1) {
        throw new ConflictException(
          msgWith('holding.occurrenceAhead', [String(rank), String(same.length)]),
        );
      }
    }
    // TER is a property of the fund. Use the user value when given, otherwise try
    // to fetch the ongoing charge from Yahoo (best-effort, keyless).
    const ter =
      dto.ter ?? (asset.ticker ? await this.etfComposition.fetchExpenseRatio(asset.ticker) : null);
    if (ter != null) {
      await this.prisma.asset.update({ where: { id: asset.id }, data: { ter } });
    }

    const holding = await this.prisma.holding.create({
      data: {
        accountId: id,
        assetId: asset.id,
        quantity: dto.quantity,
        costBasis: dto.costBasis ?? null,
        feesTotal: dto.feesTotal ?? null,
        entryDate: entryDay(dto.entryDate),
      },
    });
    // The line exists from here on. A first price that Yahoo cannot serve right
    // now is not a reason to answer an error for a line that was created.
    try {
      await this.priceEtf(asset.id, asset.ticker);
    } catch (err) {
      if (!(err instanceof SourceUnavailableError)) throw err;
      this.logger.warn(`Holding ${holding.id} created without a first price: ${err.message}`);
    }
    return holding;
  }

  /**
   * Repair a line already held: its quantity, what it cost, the fees paid on it, the
   * fund's TER, whether it is declared worth nothing, and the day it entered the
   * portfolio. Six fields, every one of them optional, and an absent key leaves the
   * column alone.
   *
   * `null` clears the four that are allowed to stand empty: `costBasis`, `feesTotal`,
   * `ter` and `entryDate`. It clears nothing on the other two. On `quantity` it is
   * refused with a 400 by the DTO, for the same reason the zero below is refused: a
   * held line without a quantity is not a line. On `worthless` it is accepted and does
   * nothing, exactly as an absent key does, because only `true` and `false` are read
   * below; the declaration is taken back with `false`, never with a null.
   *
   * The values arrive as decimal strings and land in their Decimal columns untouched:
   * a quantity of 0.123456789012345678 coins survives this route, which it would not
   * if it were read through a float on the way in.
   *
   * The TER lives on the Asset rather than on the line, so it is written there, and
   * two lines of the same fund on two accounts see the same correction. That is the
   * fund's own charge, not a property of one holding, and it was already so before
   * this route existed.
   */
  async updateHolding(
    userId: string,
    accountId: string,
    holdingId: string,
    dto: PatchHoldingDto,
  ): Promise<Repair<Prisma.HoldingGetPayload<object>>> {
    const holding = await this.ownedHolding(userId, accountId, holdingId);
    // Zero is refused rather than stored: a line of nothing values at nothing and stays
    // in every list, which is not what somebody correcting a quantity means. Deleting
    // the line is the other route, and the message says so.
    if (dto.quantity !== undefined && new Decimal(dto.quantity).isZero()) {
      throw new BadRequestException(msg('holding.quantityZero'));
    }
    // And on a line whose lots have taken over, none of the quantity, the amount invested
    // and the fees paid is accepted: all three are what the lots say, so any of those values
    // would land in a column nothing reads and the reader would watch their correction have
    // no effect. The screen does not offer those three fields in that state; this is for
    // every other caller, and it answers 400 with the sentence that says where to correct
    // them instead. The three stated columns stay exactly as they were typed, which is what
    // comes back the day the last lot is deleted.
    //
    // The fees are in that set for the same reason: the fee stated on each lot is the
    // line's answer, so a typed total lands under a column nobody reads, which is the
    // editable-box-over-a-derived-value trap again.
    //
    // They are refused on a narrower condition than the other two, and the difference is
    // the whole of it: a lot has to *state* a fee. A quantity and an amount are on every
    // lot, so the existence of a lot answers for those; a fee is a column an import fills
    // only when its file had one, and refusing the typed amount on a line whose lots are
    // silent about fees is refusing to record the only figure anybody has. That is the
    // state an imported portfolio is normally in, and it left the reader with a locked
    // field over a total nothing read.
    //
    // The other three fields are not derived from a purchase history and stay editable: the
    // fund's own charges, the day the line entered the portfolio, and the declaration that
    // it is worth nothing.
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
      await this.prisma.asset.update({
        where: { id: holding.assetId },
        data: { ter: dto.ter },
      });
    }
    const data: Prisma.HoldingUpdateInput = {};
    if (dto.quantity !== undefined) data.quantity = dto.quantity;
    if (dto.costBasis !== undefined) data.costBasis = dto.costBasis;
    if (dto.feesTotal !== undefined) data.feesTotal = dto.feesTotal;
    // Declaring a line dead a second time keeps the date already stored: re-saving
    // the same form must not move it, and the reader who wants it recomputed takes
    // the declaration back and makes it again.
    if (dto.worthless === true && !holding.worthlessAt) {
      data.worthlessAt = await this.deathDayOf(holding.assetId);
    }
    if (dto.worthless === false) data.worthlessAt = null;
    // An absent key leaves the statement alone; `null` takes it back and the rebuilt
    // history falls back to the day the line was created.
    if (dto.entryDate !== undefined) data.entryDate = entryDay(dto.entryDate);
    const result = await this.prisma.holding.update({ where: { id: holding.id }, data });
    // The earlier of where the line's history began before and after the repair: moving
    // an entry date back reaches days the old one never touched, moving it forward
    // leaves days that have to stop counting the line.
    const before = historyStartOf(holding);
    const after = historyStartOf(result);
    return { result, from: before < after ? before : after };
  }

  /**
   * Delete a held line. The asset it points at stays: it may be held on another
   * account, it carries the price history, and its `onDelete: Restrict` says as much.
   * The dated buy/sell lots stay too, so a line deleted by mistake and entered again
   * keeps its lot history and its realised gain.
   */
  async removeHolding(
    userId: string,
    accountId: string,
    holdingId: string,
  ): Promise<Repair<{ ok: true }>> {
    const holding = await this.ownedHolding(userId, accountId, holdingId);
    await this.prisma.holding.delete({ where: { id: holding.id } });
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
    await this.ownedAccount(userId, accountId);
    const lot = await this.prisma.trade.findFirst({
      where: { id: lotId, accountId, userId },
      select: { id: true, date: true, assetId: true },
    });
    if (!lot) throw new NotFoundException(msg('lot.notFound'));
    const line =
      lot.assetId &&
      (await this.prisma.holding.findFirst({
        where: { accountId, assetId: lot.assetId },
        select: { id: true },
      }));
    if (line) throw new BadRequestException(msg('lot.stillOnALine'));
    await this.prisma.trade.delete({ where: { id: lot.id } });
    return { result: { ok: true }, from: startOfUtcDay(lot.date) };
  }

  /**
   * The one starting point this application can offer a reader who is asked what they
   * have paid into a capped envelope: what their buy orders on it add up to.
   *
   * It is an estimate and the route says so by its shape: it returns the sum, how many
   * orders it is made of and the span they cover, so the screen can show the working
   * rather than a bare figure. What is returned is never written anywhere by this
   * method, the reader reads it, corrects it, and states their own number.
   *
   * Why it can be wrong, in both directions, and why no amount of care here fixes that:
   *
   *  - **too high**, whenever an order was paid for with the proceeds of a sale made
   *    inside the plan. That money never left the envelope and consumed no ceiling, and
   *    it is counted here as if it had been paid in;
   *  - **too low**, whenever money was paid in and not invested, or invested through an
   *    order this application does not hold. A versement waiting in the compte espèces
   *    appears in no order at all, and 24 orders imported from a broker are 24 orders
   *    and not the history of a plan opened in 2019.
   *
   * Orders quoted in another currency are left out and counted apart rather than added:
   * nothing in this build converts (see `valuation-currency.ts`), and folding a 3 000 USD
   * order into a euro total would be the silent conversion the whole application refuses.
   */
  async contributionEstimate(userId: string, accountId: string): Promise<ContributionEstimate> {
    await this.ownedAccount(userId, accountId);
    const orders = await readLots(this.prisma, {
      where: { accountId, side: 'buy' },
      order: 'walk',
      select: { date: true, amount: true, currency: true },
    });
    const counted = orders.filter((it) => isValuationCurrency(it.currency));
    return {
      amountEur: counted
        .reduce((total, it) => total.plus(new Decimal(it.amount.toString())), new Decimal(0))
        .toFixed(2),
      orders: counted.length,
      otherCurrencyOrders: orders.length - counted.length,
      from: counted[0] ? ymd(counted[0].date) : null,
      to: counted.at(-1) ? ymd(counted.at(-1)!.date) : null,
    };
  }

  /** The dated balance history of one account, newest first: what a reader picks a
   * line from to correct it. */
  async listBalances(userId: string, accountId: string) {
    await this.ownedAccount(userId, accountId);
    return this.prisma.manualBalance.findMany({
      where: { accountId },
      orderBy: { date: 'desc' },
      select: { id: true, date: true, balance: true, currency: true },
    });
  }

  /**
   * Repair a manual balance: its amount, its date, what the step to it was, or all three.
   *
   * A balance moved onto a day that already carries one is refused rather than merged.
   * The unique index `(accountId, date)` makes the two rows impossible, and the two
   * possible answers are to overwrite the other day's figure or to say no; saying no
   * is the only one that never destroys a figure the reader did not name.
   *
   * `changeKind` is the odd one of the three: it states what the step from the previous
   * balance to this one was made of and touches no figure at all, which is why it can be
   * written without the history behind it being recomputed. That is `from` staying null
   * below, and it is what makes the gesture on /movements a click rather than a wait.
   */
  async updateBalance(
    userId: string,
    accountId: string,
    balanceId: string,
    dto: PatchBalanceDto,
  ): Promise<Restatement<Prisma.ManualBalanceGetPayload<object>>> {
    const balance = await this.ownedBalance(userId, accountId, balanceId);
    const data: Prisma.ManualBalanceUpdateInput = {};
    if (dto.balance !== undefined) data.balance = dto.balance;
    if (dto.changeKind !== undefined) data.changeKind = dto.changeKind;
    if (dto.date !== undefined) {
      const day = startOfUtcDay(new Date(dto.date));
      if (day.getTime() !== balance.date.getTime()) {
        const taken = await this.prisma.manualBalance.findFirst({
          where: { accountId, date: day },
          select: { id: true },
        });
        if (taken) throw new ConflictException(msg('balance.dateTaken'));
      }
      data.date = day;
    }
    const result = await this.prisma.manualBalance.update({ where: { id: balance.id }, data });
    // A balance is a step that lasts until the next one, so correcting its amount makes
    // every day from its own date stale. Moving it makes both days stale, and the
    // earlier of the two is where the recomputation has to start. A call that named
    // neither leaves every stored point standing on the figure it was computed from.
    const moved = dto.balance !== undefined || dto.date !== undefined;
    const from = !moved ? null : balance.date < result.date ? balance.date : result.date;
    return { result, from };
  }

  /** Delete one dated balance. The account keeps the rest of its history, and its
   * current value falls back to whatever the next most recent balance says. */
  async removeBalance(
    userId: string,
    accountId: string,
    balanceId: string,
  ): Promise<Repair<{ ok: true }>> {
    const balance = await this.ownedBalance(userId, accountId, balanceId);
    await this.prisma.manualBalance.delete({ where: { id: balance.id } });
    return { result: { ok: true }, from: balance.date };
  }

  /** Add a crypto holding by ticker (any coin Yahoo prices as `<SYMBOL>-EUR`),
   * so users are not limited to the on-chain BTC/ETH address flow. */
  async addCryptoHolding(userId: string, id: string, dto: AddCryptoHoldingDto) {
    await this.ownedAccount(userId, id);
    const symbol = dto.symbol.trim().toUpperCase();
    // "Yahoo has no such ticker" and "Yahoo is down" arrive here as the same null, so the
    // outage is raised as one rather than blamed on the reader's ticker.
    const quote = await this.etfPrice.getQuote(`${symbol}-EUR`).catch((err: unknown) => {
      throw this.asOutage(err);
    });
    if (!quote) {
      throw new BadRequestException(msgWith('asset.unknownCryptoTicker', symbol));
    }
    const asset = await this.upsertCryptoAsset(userId, symbol, symbol);
    const holding = await this.prisma.holding.create({
      data: {
        accountId: id,
        assetId: asset.id,
        quantity: dto.quantity,
        costBasis: dto.costBasis ?? null,
        entryDate: entryDay(dto.entryDate),
      },
    });
    await this.upsertDailyPrice(asset.id, utcToday(), quote.price, quote.currency);
    return holding;
  }

  /**
   * Re-price the lines of one account. A source that is down does not abandon
   * the lines the other source could still price, and it is not reported as a
   * successful refresh either: `unpriced` counts the lines that kept the price
   * they already had. When nothing at all could be priced because a source was
   * down, the whole call says so rather than answering a cheerful zero.
   *
   * A quote that came back in another currency is a third outcome and gets its own
   * count. It is not `refreshed`: nothing converts money, so that price will never
   * reach a total, and reporting it as a refreshed line tells the reader the exact
   * opposite of what they will see on the page afterwards.
   */
  private async refreshHoldingPrices(accountId: string): Promise<RefreshReport> {
    const holdings = await this.prisma.holding.findMany({
      where: { accountId },
      include: { asset: true },
    });
    let refreshed = 0;
    let unpriced = 0;
    let foreignCurrency = 0;
    let outage: SourceUnavailableError | null = null;

    // Crypto holdings (e.g. held on an exchange) are priced in one CoinGecko call.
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
      }
      // Backfill the fund's ongoing charge from Yahoo when we don't have one yet
      // (leaves any user-entered value untouched). Best-effort, never fatal.
      if (
        ['etf', 'stock', 'fund'].includes(h.asset.kind) &&
        h.asset.ticker &&
        h.asset.ter == null
      ) {
        const ter = await this.etfComposition.fetchExpenseRatio(h.asset.ticker);
        if (ter != null)
          await this.prisma.asset.update({ where: { id: h.asset.id }, data: { ter } });
      }
    }

    if (refreshed === 0 && outage) throw this.asOutage(outage);
    return { refreshed, unpriced, foreignCurrency };
  }

  /**
   * A source that did not answer becomes a 503 naming it, never a 500 and never
   * a made-up value. Anything else passes through untouched, so a wrong ISIN
   * stays the 400 it always was.
   */
  private asOutage(err: unknown): unknown {
    if (err instanceof SourceUnavailableError) {
      return new ServiceUnavailableException(msgWith('source.unavailable', err.source));
    }
    return err;
  }

  private async resolveEtfAsset(userId: string, isin: string) {
    const clean = isin.trim().toUpperCase();
    const existing = await this.prisma.asset.findFirst({ where: { userId, isin: clean } });
    if (existing) return existing;
    const resolved = await this.openFigi.resolveIsin(clean);
    const forced = await this.prisma.appSetting.findUnique({
      where: { key: forcedSymbolKey(clean) },
    });
    return this.prisma.asset.create({
      data: {
        userId,
        kind: 'etf',
        isin: clean,
        ticker: forced ? forced.value || null : resolved.yahooSymbol,
        name: resolved.name,
        currency: VALUATION_CURRENCY,
      },
    });
  }

  /**
   * Fetch and store today's price for an ETF asset. Answers the currency the quote
   * came in, or null when there was no quote at all.
   *
   * The currency is the answer rather than a boolean because a stored quote and a
   * usable quote are two different things: nothing converts money here, so a close in
   * dollars is filed correctly and then read by no valuation. The caller has to be
   * able to tell those two outcomes apart.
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
    const existing = await this.prisma.asset.findFirst({
      where: coingeckoId
        ? { userId, coingeckoId }
        : { userId, kind: 'crypto', ticker: symbol, contract: null },
    });
    if (existing) return existing;
    // A coin first typed by ticker is the one a chain later reports: it gains its id
    // rather than a twin, so a wallet given an address keeps its line and that line's past.
    if (coingeckoId) {
      const typed = await this.prisma.asset.findFirst({
        where: { userId, kind: 'crypto', ticker: symbol, coingeckoId: null, contract: null },
      });
      if (typed)
        return this.prisma.asset.update({ where: { id: typed.id }, data: { coingeckoId } });
    }
    return this.prisma.asset.create({
      data: {
        userId,
        kind: 'crypto',
        ticker: symbol,
        name,
        coingeckoId,
        currency: VALUATION_CURRENCY,
      },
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
    const existing = await this.prisma.asset.findFirst({ where: { userId, contract } });
    if (existing) return existing;
    // This wallet's line of a token filed by its symbol before contracts were kept stays
    // the line, with its cost basis and its lots.
    const filed = await this.prisma.holding.findFirst({
      where: {
        accountId,
        asset: { kind: 'crypto', ticker: bal.symbol, coingeckoId: null, contract: null },
      },
      select: { assetId: true },
    });
    const elsewhere =
      filed &&
      (await this.prisma.holding.findFirst({
        where: { assetId: filed.assetId, accountId: { not: accountId } },
        select: { id: true },
      }));
    if (filed && !elsewhere) {
      return this.prisma.asset.update({ where: { id: filed.assetId }, data: { contract } });
    }
    const asset = await this.prisma.asset.create({
      data: {
        userId,
        kind: 'crypto',
        ticker: bal.symbol,
        name: bal.name,
        contract,
        currency: VALUATION_CURRENCY,
      },
    });
    if (filed) {
      // The symbol also files another account's line: only this wallet's moves.
      const moved = { where: { accountId, assetId: filed.assetId }, data: { assetId: asset.id } };
      await this.prisma.holding.updateMany(moved);
      await this.prisma.trade.updateMany(moved);
    }
    return asset;
  }

  /**
   * Whether this line carries a dated lot, which is what decides whether its quantity is
   * the stated one or the lots'. A count and not the lots themselves: the question is
   * whether there is one, and the answer costs one indexed statement.
   */
  private async hasLots(holding: { accountId: string; assetId: string }): Promise<boolean> {
    const found = await this.prisma.trade.findFirst({
      where: { accountId: holding.accountId, assetId: holding.assetId },
      select: { id: true },
    });
    return found !== null;
  }

  /**
   * Whether a lot of this line states a fee, which is what decides whether its brokerage is
   * the lots' sum or the amount typed on the line. `hasLots` cannot answer it: a lot with a
   * `fee` of null says nothing about what the order cost, and reading it as an answer is
   * what made the typed column unreadable and uncorrectable at once.
   */
  private async hasStatedFees(holding: { accountId: string; assetId: string }): Promise<boolean> {
    const found = await this.prisma.trade.findFirst({
      where: { accountId: holding.accountId, assetId: holding.assetId, fee: { not: null } },
      select: { id: true },
    });
    return found !== null;
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!account) throw new NotFoundException(msg('account.notFound'));
    return account;
  }

  /**
   * A held line, checked on both identifiers its path carries: the line must belong to
   * that account and the account to that reader. Reading only the line's owner would be
   * enough for the isolation, and would let a reader address one of their own lines
   * through the wrong account id, which is a path that means nothing.
   */
  private async ownedHolding(userId: string, accountId: string, holdingId: string) {
    const holding = await this.prisma.holding.findFirst({
      where: { id: holdingId, accountId, account: { userId } },
      // The two dates come along because a repair to this line invalidates the stored
      // history from where the line's own history begins, and that is what they say.
      // `accountId` comes back rather than being taken from the path: it is what a lot is
      // keyed on beside the asset, and reading it off the row that was checked keeps the
      // two from ever naming different accounts.
      select: {
        id: true,
        accountId: true,
        assetId: true,
        worthlessAt: true,
        entryDate: true,
        createdAt: true,
      },
    });
    if (!holding) throw new NotFoundException(msg('holding.notFound'));
    return holding;
  }

  /**
   * The day a line stopped being worth anything, deduced rather than asked for.
   *
   * The moment the reader writes the declaration is almost never the one the security
   * died: a share delisted in March and declared in August would drop the curve in
   * August, five months after the fall. Today's value is right either way; the history
   * would be wrong, and the history is the whole reason the line is kept instead of
   * deleted.
   *
   * The last day a quote exists for is the closest thing the product knows to that
   * day, and it errs in the right direction: a source stops answering when the
   * security stops trading, so the last stored price sits within days of the end.
   * Every currency counts, not only the one totals are read in: an American share
   * delisted in March last quoted in March, in dollars, and that day is the answer.
   *
   * A line with no stored price at all has no such day, and inventing one would be a
   * fabrication rather than a deduction: it takes today, the one day that is a fact,
   * the reader really did say so today. At UTC midnight like every deduced day, because
   * the reconstruction
   * compares it against price days stored at UTC midnight.
   */
  private async deathDayOf(assetId: string): Promise<Date> {
    // One row read on the leading edge of `@@unique([assetId, date, currency])`,
    // rather than a max over the whole series: a line held since 2015 has thousands
    // of rows and this route answers a click.
    const last = await this.prisma.priceHistory.findFirst({
      where: { assetId },
      orderBy: { date: 'desc' },
      select: { date: true },
    });
    return last?.date ?? utcToday();
  }

  /** A dated balance, checked on both identifiers of its path, like a held line. */
  private async ownedBalance(userId: string, accountId: string, balanceId: string) {
    const balance = await this.prisma.manualBalance.findFirst({
      where: { id: balanceId, accountId, account: { userId } },
      select: { id: true, date: true },
    });
    if (!balance) throw new NotFoundException(msg('balance.notFound'));
    return balance;
  }

  /**
   * The stored key for a provider, or undefined when the reader never pasted one.
   *
   * A row that is there and does not open is its own case, and not an absent key: it
   * is what a `pg_dump` restored under another SECRET_ENCRYPTION_KEY leaves behind.
   * Left to itself the AES failure came out of here as a bare Error, went through the
   * `catch` around the sync, which passes anything that is not a source outage
   * straight on, and reached the reader as a 500 with no sentence in it. Naming the
   * variable is the only thing that turns that into something to act on.
   */
  private async userKey(userId: string, provider: string): Promise<string | undefined> {
    const cred = await this.prisma.credential.findFirst({ where: { userId, provider } });
    if (!cred) return undefined;
    try {
      return this.secrets.decrypt({
        ciphertext: cred.ciphertext,
        iv: cred.iv,
        authTag: cred.authTag,
      });
    } catch {
      throw new BadRequestException(msg('credential.unreadable'));
    }
  }

  /**
   * Store (or update) today's price for an asset in a given currency, and file the
   * currency on the asset itself.
   *
   * `Asset.currency` written `EUR` by the creation paths and read by nobody leaves the
   * one column that can name a dollar line saying euro about it.
   * The quote is the only place the truth is known, so it is recorded here, at the
   * single funnel every daily quote goes through. The write is conditional, so a line
   * already filed in the right currency costs nothing.
   */
  private async upsertDailyPrice(
    assetId: string,
    date: Date,
    price: number,
    currency: string,
  ): Promise<void> {
    await this.prisma.priceHistory.upsert({
      where: { assetId_date_currency: { assetId, date, currency } },
      create: { assetId, date, price, currency },
      update: { price },
    });
    await this.prisma.asset.updateMany({
      where: { id: assetId, currency: { not: currency } },
      data: { currency },
    });
  }
}
