import {
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { Asset } from '../generated/prisma/client';
import { EtfPriceService } from '../integrations/etf-price.service';
import { PriceService } from '../integrations/price.service';
import { SourceUnavailableError } from '../integrations/http';
import { msg, msgWith, formatRetryDelay } from '../common/errors';
import { utcToday, ymd } from '../common/date-utc';
import { VALUATION_CURRENCY, isValuationCurrency } from '../common/valuation-currency';

/**
 * How long a security waits between two hand-made refreshes.
 *
 * A button on every row is a door onto the price sources from any click, and they count
 * requests: without a wait, a reader clicking down a column of thirty lines hits a rate
 * limit and gets a page full of nothing, which is worse than the stale price they were
 * replacing. Long enough that clicking down a column is pointless, short enough that a
 * reader watching one line on a moving day is not locked out of it.
 *
 * The single place the number lives: anything else offering to fetch a quote on demand
 * reads it here rather than choosing a second value.
 */
export const QUOTE_REFRESH_COOLDOWN_MS = 120_000;

/** What one hand-made refresh did, or how long is left before it may be tried. */
export interface QuoteRefreshResult {
  /** The stored quote after the call, null when no source had one. */
  price: number | null;
  /** The day that quote is from (`YYYY-MM-DD`), null when there is none. */
  priceDate: string | null;
  /** The currency the quote came back in, when it is not the one totals are read in. */
  quoteCurrency: string | null;
  /**
   * Seconds until this security may be refreshed by hand again, and zero when no wait
   * was started because no source was asked. Zero is the honest answer there rather
   * than the cooldown's length: the browser starts its countdown from this number.
   */
  cooldownSeconds: number;
}

/**
 * The 429 a click during the wait gets.
 *
 * It carries the seconds left as a number as well as in words: the browser forgets the
 * wait when the page is reloaded, and the number is what lets it pick the countdown back
 * up instead of leaving the reader to click again to find out.
 */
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
 * Refreshing one security's price, from its own row: the warning that a price is stale
 * sits on the row, so the way out of it has to be there too.
 *
 * Deliberately narrow. It refreshes the quote of one asset and writes nothing else: no
 * chain sync, no TER backfill, no reaching back for history the line never had. Those
 * belong to the account refresh.
 *
 * What it cannot skip is the point of the day, because a quote is what a line, its
 * account and the net worth are valued from. It says whether one was written, and the
 * route takes the point.
 *
 * The wait is held in memory, per asset, like the rate-limiter counters in
 * `throttling.ts`: one process, no Redis to run, and losing it on a restart costs one
 * extra request.
 */
@Injectable()
export class QuoteRefreshService {
  private readonly logger = new Logger(QuoteRefreshService.name);
  /** assetId -> the instant its last hand-made refresh was accepted. */
  private readonly lastRefresh = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly etfPrice: EtfPriceService,
    private readonly price: PriceService,
  ) {}

  /**
   * Refresh the quote of the security behind one held line.
   *
   * The line is read on its owner first, so another reader's line is a 404 before any
   * network call, and the cooldown is checked next, so a click during the wait costs
   * nothing. The wait starts only when a fetch was actually made: a call refused for
   * being too soon must not push its own deadline further away, and a source that did
   * not answer leaves nothing to wait for.
   */
  async refreshForHolding(
    userId: string,
    holdingId: string,
  ): Promise<{ result: QuoteRefreshResult; wrote: boolean }> {
    const holding = await this.prisma.holding.findFirst({
      where: { id: holdingId, account: { userId } },
      include: { asset: true },
    });
    if (!holding) throw new NotFoundException(msg('holding.notFound'));

    const left = this.secondsLeft(holding.assetId);
    if (left > 0) throw new TooSoonException(left);

    const asset = holding.asset;
    const { asked, quote } = await this.refreshAssets([asset]).catch((err: unknown) => {
      if (!(err instanceof SourceUnavailableError)) throw err;
      // A source that did not answer is a 503 naming it, never a made-up value. The
      // cooldown does not start: nothing was fetched, so nothing has to be waited for,
      // and a reader whose source was briefly down may click again straight away.
      this.logger.warn(`Holding ${holdingId}: ${asset.name} kept its price: ${err.message}`);
      throw new ServiceUnavailableException(msgWith('source.unavailable', err.source));
    });
    if (asked) this.lastRefresh.set(asset.id, Date.now());

    // Read back rather than echoed: what the row will show is what is stored, and a
    // quote filed in another currency leaves the euro price of the line untouched.
    const latest = await this.prisma.priceHistory.findFirst({
      where: { assetId: asset.id, currency: VALUATION_CURRENCY },
      orderBy: { date: 'desc' },
      select: { date: true, price: true },
    });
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
        // CoinGecko is asked for euros and answers in euros, so a coin priced here is
        // priced in the currency every total reads.
        if (found !== undefined) quote = { price: found, currency: VALUATION_CURRENCY };
      } else {
        const symbol = yahooSymbol(asset);
        if (symbol) {
          asked = true;
          quote = await this.etfPrice.getQuote(symbol);
        }
      }
    } catch (err) {
      if (err instanceof SourceUnavailableError) await recordQuote(this.prisma, ids, err.reason);
      throw err;
    }
    if (!asked) return { asked, quote };
    if (!quote) {
      await recordQuote(this.prisma, ids, 'empty');
      return { asked, quote };
    }

    const today = utcToday();
    for (const id of ids) {
      await this.prisma.priceHistory.upsert({
        where: { assetId_date_currency: { assetId: id, date: today, currency: quote.currency } },
        create: { assetId: id, date: today, price: quote.price, currency: quote.currency },
        update: { price: quote.price },
      });
    }
    await this.prisma.asset.updateMany({
      where: { id: { in: ids }, currency: { not: quote.currency } },
      data: { currency: quote.currency },
    });
    await recordQuote(this.prisma, ids, null);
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
  prisma: PrismaService,
  ids: string[],
  failure: string | null,
): Promise<void> {
  await prisma.asset.updateMany({
    where: failure ? { id: { in: ids } } : { id: { in: ids }, quoteError: { not: null } },
    data: { quoteError: failure, quoteErrorAt: failure ? new Date() : null },
  });
}
