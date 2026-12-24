import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import { toBig } from '../prisma/columns';
import type { Models } from '../prisma/contract';
import { DB, type Db, type Queryable } from '../prisma/db';
import { EtfPriceService } from '../integrations/etf-price.service';
import { PriceService } from '../integrations/price.service';
import { SourceUnavailableError } from '../integrations/http';
import { msg, msgWith, formatRetryDelay } from '../common/errors';
import { utcToday, ymd } from '../common/date-utc';
import {
  VALUATION_CURRENCY,
  isValuationCurrency,
  storablePrice,
} from '../common/valuation-currency';

type Asset = Scalars<Models.public_Asset>;

/** Between two hand-made refreshes of one security, so clicking down a column cannot exhaust a source's rate limit. */
export const QUOTE_REFRESH_COOLDOWN_MS = 120_000;

/** What one hand-made refresh did, or how long is left before it may be tried. */
export interface QuoteRefreshResult {
  /** The stored quote after the call, null when no source had one. */
  price: number | null;
  /** The day that quote is from (`YYYY-MM-DD`), null when there is none. */
  priceDate: string | null;
  /** The currency the quote came back in, when it is not the one totals are read in. */
  quoteCurrency: string | null;
  /** Zero when no source was asked: the browser starts its countdown from this. */
  cooldownSeconds: number;
}

/** The 429 during the wait, with the seconds left as a number so a reload can resume the countdown. */
class TooSoonException extends HttpException {
  constructor(seconds: number) {
    super(
      {
        statusCode: 429,
        message: msgWith('price.refreshTooSoon', formatRetryDelay(seconds)),
        retryAfterSeconds: seconds,
      },
      429,
    );
  }
}

/**
 * Refreshes one security's quote from its row, and nothing else. The wait is held in
 * memory per asset, like `throttling.ts`: a restart costs one extra request.
 */
@Injectable()
export class QuoteRefreshService {
  private readonly logger = new Logger(QuoteRefreshService.name);
  /** assetId -> the instant its last hand-made refresh was accepted. */
  private readonly lastRefresh = new Map<string, number>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly etfPrice: EtfPriceService,
    private readonly price: PriceService,
  ) {}

  /**
   * Ownership is checked before any network call, then the cooldown. The wait starts only
   * once a fetch was actually made.
   */
  async refreshForHolding(
    userId: string,
    holdingId: string,
  ): Promise<{ result: QuoteRefreshResult; wrote: boolean }> {
    const holding = await this.db.orm.public.Holding.where({ id: holdingId })
      .where((h) => h.account.some({ userId }))
      .include('asset')
      .first();
    if (!holding) throw new NotFoundException(msg('holding.notFound'));

    const left = this.secondsLeft(holding.assetId);
    if (left > 0) throw new TooSoonException(left);

    const asset = holding.asset;
    const { asked, quote } = await this.refreshAssets([asset]).catch((err: unknown) => {
      if (!(err instanceof SourceUnavailableError)) throw err;
      // A 503 naming the source, never a made-up value; no wait starts.
      this.logger.warn(`Holding ${holdingId}: ${asset.name} kept its price: ${err.message}`);
      throw new ServiceUnavailableException(msgWith('source.unavailable', err.source));
    });
    if (asked) this.lastRefresh.set(asset.id, Date.now());

    // Read back: a quote in another currency leaves the euro price untouched.
    const latest = await this.db.orm.public.PriceHistory.where({
      assetId: asset.id,
      currency: VALUATION_CURRENCY,
    })
      .orderBy((p) => p.date.desc())
      .select('date', 'price')
      .first();
    return {
      result: {
        price: latest ? Number(latest.price.toString()) : null,
        priceDate: latest ? ymd(latest.date) : null,
        quoteCurrency: quote && !isValuationCurrency(quote.currency) ? quote.currency : null,
        cooldownSeconds: asked ? Math.ceil(QUOTE_REFRESH_COOLDOWN_MS / 1000) : 0,
      },
      wrote: quote !== null,
    };
  }

  /**
   * Ask the source behind these copies of one security for today's quote, file it on every
   * copy, and write down on each whether the source answered. `asked` is false when nothing
   * here can price it: a fund held by its ISIN alone has no ticker to give Yahoo and no
   * CoinGecko id, and the demo data ships one. A source that did not answer throws, once
   * its failure is written.
   */
  async refreshAssets(
    assets: Asset[],
  ): Promise<{ asked: boolean; quote: { price: number; currency: string } | null }> {
    const asset = assets[0]!;
    const ids = assets.map((a) => a.id);
    let quote: { price: number; currency: string } | null = null;
    let asked = false;
    try {
      if (asset.kind === 'crypto' && asset.coingeckoId) {
        asked = true;
        const prices = await this.price.getCryptoPricesEur([asset.coingeckoId]);
        const found = prices[asset.coingeckoId];
        if (found !== undefined) quote = { price: found, currency: VALUATION_CURRENCY };
      } else {
        const symbol = yahooSymbol(asset);
        if (symbol) {
          asked = true;
          quote = await this.etfPrice.getQuote(symbol);
        }
      }
    } catch (err) {
      if (err instanceof SourceUnavailableError) await recordQuote(this.db, ids, err.reason);
      throw err;
    }
    if (!asked) return { asked, quote };
    if (quote && !storablePrice(quote.price)) quote = null;
    if (!quote) {
      await recordQuote(this.db, ids, 'empty');
      return { asked, quote };
    }

    const today = utcToday();
    const { currency } = quote;
    const price = toBig(quote.price);
    for (const id of ids) {
      await this.db.orm.public.PriceHistory.upsert({
        create: { assetId: id, date: today, price, currency },
        update: { price },
        conflictOn: ['assetId', 'date', 'currency'],
      });
    }
    await this.db.orm.public.Asset.where((a) => a.id.in(ids))
      .where((a) => a.currency.neq(currency))
      .updateAndCount({ currency });
    await recordQuote(this.db, ids, null);
    if (!isValuationCurrency(quote.currency)) {
      this.logger.warn(`${asset.name} is quoted in ${quote.currency}, which no total reads`);
    }
    return { asked, quote };
  }

  /** Seconds left on this asset's wait, zero when it may be refreshed now. */
  private secondsLeft(assetId: string): number {
    const last = this.lastRefresh.get(assetId);
    if (last === undefined) return 0;
    const left = QUOTE_REFRESH_COOLDOWN_MS - (Date.now() - last);
    return left > 0 ? Math.ceil(left / 1000) : 0;
  }
}

/**
 * The symbol Yahoo knows this asset by, or null when nothing here can price it. Same
 * mapping as the account refresh: a coin entered by ticker and without a CoinGecko id
 * is quoted as `<TICKER>-EUR`. A chain token never is: its ticker is whatever its contract
 * chose, and `BTC-EUR` would price anyone's token named BTC as bitcoin.
 */
export function yahooSymbol(asset: {
  kind: string;
  ticker: string | null;
  coingeckoId: string | null;
  contract?: string | null;
}): string | null {
  if (['etf', 'stock', 'fund'].includes(asset.kind)) return asset.ticker;
  if (asset.kind === 'crypto' && !asset.coingeckoId && !asset.contract && asset.ticker) {
    return `${asset.ticker}-EUR`;
  }
  return null;
}

/**
 * Write down how the last fetch of these assets went: an `OutageReason`, `empty` when
 * the source answered with nothing, or null when it answered. Clearing touches only the
 * rows that carry a failure, so a healthy fetch costs one statement that writes nothing.
 */
export async function recordQuote(
  db: Queryable,
  ids: string[],
  failure: string | null,
): Promise<void> {
  await db.orm.public.Asset.where((a) => a.id.in(ids))
    .with((q) => !failure && q.where((a) => a.quoteError.isNotNull()))
    .updateAndCount({ quoteError: failure, quoteErrorAt: failure ? new Date() : null });
}
