import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import { toBig } from '../prisma/columns';
import type { Models } from '../prisma/contract';
import { DB, type Db } from '../prisma/db';
import { forcedSymbolKey } from '../settings/settings.service';
import { QuoteRefreshService, yahooSymbol } from '../positions/quote-refresh.service';
import { BINANCE_EUR } from '../accounts/snapshots.service';
import { YAHOO } from '../integrations/etf-price.service';
import { BINANCE, COINGECKO } from '../integrations/price.service';
import { SourceUnavailableError } from '../integrations/http';
import { VALUATION_CURRENCY, storablePrice } from '../common/valuation-currency';
import { ymd } from '../common/date-utc';
import { msg, msgWith } from '../common/errors';

type Asset = Scalars<Models.public_Asset>;

/** One security, every reader's copy of it at once, as "Prices and sources" lists it. */
export interface QuoteLine {
  /** What the three corrections name the security by. */
  key: string;
  name: string;
  kind: string;
  isin: string | null;
  /** What its source is asked for: a Yahoo symbol or a CoinGecko id. */
  symbol: string | null;
  /** Where its prices come from, the daily quote first. Empty: only a person prices it. */
  sources: string[];
  /** The symbol was set by an administrator, not resolved from the ISIN. */
  forced: boolean;
  /** The oldest of the copies' latest euro prices, so one copy left behind shows. */
  priceDate: string | null;
  price: number | null;
  /** The last fetch that came back empty, unless a price arrived since. */
  failure: { reason: string; at: string } | null;
  holders: number;
}

/** Which rows are one security: the same ISIN, coin or ticker, whoever holds it. */
function keyOf(
  a: Pick<Asset, 'id' | 'kind' | 'isin' | 'ticker' | 'coingeckoId' | 'contract'>,
): string {
  if (a.isin) return `isin:${a.isin}`;
  if (a.coingeckoId) return `coingecko:${a.coingeckoId}`;
  if (a.contract) return `contract:${a.contract}`;
  if (a.ticker) return `${a.kind}:${a.ticker}`;
  return `asset:${a.id}`;
}

/** What `refreshAssets` asks a source for this copy: two copies alike are one request. */
const askedFor = (a: Asset) =>
  a.kind === 'crypto' && a.coingeckoId ? `coingecko:${a.coingeckoId}` : `yahoo:${yahooSymbol(a)}`;

function sourcesOf(a: Asset): string[] {
  if (a.kind === 'crypto' && a.coingeckoId) {
    return BINANCE_EUR[a.coingeckoId] ? [COINGECKO, BINANCE] : [COINGECKO];
  }
  return yahooSymbol(a) ? [YAHOO] : [];
}

/**
 * The administration's market data screen: each held security, where its price comes
 * from and how old it is, and the three ways out of a stuck one.
 *
 * Every write here lands on all the copies of one security, because a symbol is a fact
 * about a listing and not about a reader. Each answers the readers it touched, and the
 * route takes their points.
 */
@Injectable()
export class QuotesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly quotes: QuoteRefreshService,
  ) {}

  async list(): Promise<QuoteLine[]> {
    const assets = await this.heldAssets();
    const groups = new Map<string, Asset[]>();
    for (const a of assets) groups.set(keyOf(a), [...(groups.get(keyOf(a)) ?? []), a]);
    const isins = assets.flatMap((a) => (a.isin ? [forcedSymbolKey(a.isin)] : []));
    const forced = new Set(
      (
        await this.db.orm.public.AppSetting.where((s) => s.key.in(isins))
          .select('key')
          .all()
      ).map((s) => s.key),
    );

    const lines: QuoteLine[] = [];
    for (const [key, copies] of groups) {
      let oldest: { date: Date; price: number } | null = null;
      let unpriced = false;
      for (const copy of copies) {
        const latest = await this.db.orm.public.PriceHistory.where({
          assetId: copy.id,
          currency: VALUATION_CURRENCY,
        })
          .orderBy((p) => p.date.desc())
          .select('date', 'price')
          .first();
        if (!latest) unpriced = true;
        else if (!oldest || latest.date < oldest.date) {
          oldest = { date: latest.date, price: Number(latest.price.toString()) };
        }
      }
      const priced = unpriced ? null : oldest;
      const failed = copies
        .filter((c) => c.quoteErrorAt)
        .sort((x, y) => y.quoteErrorAt!.getTime() - x.quoteErrorAt!.getTime())[0];
      const first = copies[0]!;
      lines.push({
        key,
        // The latest copy's: the first reader to add an ISIN would otherwise name it for good.
        name: copies.at(-1)!.name,
        kind: first.kind,
        isin: first.isin,
        symbol:
          first.kind === 'crypto' && first.coingeckoId ? first.coingeckoId : yahooSymbol(first),
        sources: sourcesOf(first),
        forced: first.isin !== null && forced.has(forcedSymbolKey(first.isin)),
        priceDate: priced ? ymd(priced.date) : null,
        price: priced?.price ?? null,
        failure:
          failed && (!priced || ymd(failed.quoteErrorAt!) > ymd(priced.date))
            ? { reason: failed.quoteError!, at: failed.quoteErrorAt!.toISOString() }
            : null,
        holders: new Set(copies.map((c) => c.userId)).size,
      });
    }
    // Oldest first, and no price at all before anything: the screen exists for those.
    return lines.sort(
      (a, b) =>
        (a.priceDate ?? '').localeCompare(b.priceDate ?? '') || a.name.localeCompare(b.name),
    );
  }

  /**
   * Fetch today's quote again. Answers the readers whose figure moved. Each copy is asked
   * by its own source: another reader's older copy of the ISIN, restored under a ticker of
   * their choosing, must not decide what this one is priced at.
   */
  async refresh(key: string): Promise<string[]> {
    const bySource = new Map<string, Asset[]>();
    for (const c of await this.copiesOf(key)) {
      bySource.set(askedFor(c), [...(bySource.get(askedFor(c)) ?? []), c]);
    }
    try {
      const moved: string[] = [];
      for (const copies of bySource.values()) {
        if ((await this.quotes.refreshAssets(copies)).quote) moved.push(...owners(copies));
      }
      return [...new Set(moved)];
    } catch (err) {
      if (!(err instanceof SourceUnavailableError)) throw err;
      throw new ServiceUnavailableException(msgWith('source.unavailable', err.source));
    }
  }

  /**
   * Quote this ISIN by another symbol, or by none, then fetch again. The choice outlives
   * the rows: a reader adding the ISIN later gets it rather than the resolver's answer.
   * The prices already stored stay; a source that is down leaves its failure written.
   * None is also the way to a typed price when one reader's copy carries a ticker.
   */
  async forceSymbol(key: string, symbol: string | null): Promise<string[]> {
    const copies = await this.copiesOf(key);
    const { isin } = copies[0]!;
    if (!isin || copies.some((c) => !['etf', 'stock', 'fund'].includes(c.kind))) {
      throw new BadRequestException(msg('quotes.symbolNeedsIsin'));
    }
    const value = symbol ?? '';
    await this.db.orm.public.AppSetting.upsert({
      create: { key: forcedSymbolKey(isin), value },
      update: { value },
    });
    await this.db.orm.public.Asset.where((a) => a.id.in(copies.map((c) => c.id))).updateAndCount({
      ticker: symbol,
      quoteError: null,
      quoteErrorAt: null,
    });
    if (!symbol) return [];
    const fresh = copies.map((c) => ({ ...c, ticker: symbol }));
    const { quote } = await this.quotes.refreshAssets(fresh).catch((err: unknown) => {
      if (err instanceof SourceUnavailableError) return { quote: null };
      throw err;
    });
    return quote ? owners(copies) : [];
  }

  /** A dated price typed for a security no source prices. Answers the readers to rewrite. */
  async setPrice(key: string, day: string, price: string): Promise<string[]> {
    const copies = await this.copiesOf(key);
    if (copies.some((c) => sourcesOf(c).length > 0)) {
      throw new BadRequestException(msg('quotes.manualNeedsNoSource'));
    }
    if (!(Number(price) > 0) || !storablePrice(price)) {
      throw new BadRequestException(msg('quotes.pricePositive'));
    }
    const date = new Date(`${day}T00:00:00.000Z`);
    const stored = toBig(price);
    for (const { id } of copies) {
      await this.db.orm.public.PriceHistory.upsert({
        create: { assetId: id, date, price: stored, currency: VALUATION_CURRENCY },
        update: { price: stored },
        conflictOn: ['assetId', 'date', 'currency'],
      });
    }
    return owners(copies);
  }

  private async copiesOf(key: string): Promise<Asset[]> {
    const assets = await this.heldAssets();
    const copies = assets.filter((a) => keyOf(a) === key);
    if (copies.length === 0) throw new NotFoundException(msg('quotes.notFound'));
    return copies;
  }

  /** Every reader's securities that some line still holds, oldest first. */
  private async heldAssets(): Promise<Asset[]> {
    return await this.db.orm.public.Asset.where((a) => a.holdings.some())
      .orderBy((a) => a.createdAt.asc())
      .all();
  }
}

const owners = (copies: Asset[]) => [...new Set(copies.map((c) => c.userId))];
