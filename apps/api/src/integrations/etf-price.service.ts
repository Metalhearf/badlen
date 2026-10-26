import { Injectable, Logger } from '@nestjs/common';
import { fetchJson, quotedCurrency, quotedPrice } from './http';
import { ymd } from '../common/date-utc';

interface YahooChart {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: unknown; currency?: unknown; symbol?: string };
      timestamp?: unknown;
      indicators?: { quote?: Array<{ close?: unknown }> };
    }>;
    error?: unknown;
  };
}

export interface EtfQuote {
  price: number;
  currency: string;
}

interface HistoryPoint {
  date: string; // YYYY-MM-DD
  close: number;
}

/**
 * Closes always travel with the currency they are quoted in. Returned bare, a caller
 * storing them assumes EUR: a US listing's dollars and an LSE listing's pence land in
 * price history labelled EUR, and the valuation selects EUR rows and takes them for
 * euros.
 *
 * `currency` is null when Yahoo did not state one, and `points` is then empty:
 * closes we cannot label are closes we refuse to hand back, because the only
 * thing the caller could do with them is guess, and the guess would be EUR.
 */
export interface EtfHistory {
  currency: string | null;
  points: HistoryPoint[];
}

/** The name this source answers under, in logs and in what the reader is told. */
export const YAHOO = 'Yahoo Finance';

/**
 * ETF / stock prices from Yahoo Finance's public chart endpoint (keyless).
 * Unofficial endpoint: fine for personal self-hosted use, documented in the README.
 *
 * Both methods throw SourceUnavailableError when Yahoo is unreachable, slow or
 * answering a rate-limit page, and answer "no quote" only when Yahoo answered
 * properly and has nothing. The caller needs that difference: one means the
 * ticker is wrong, the other means the line has to keep its last known price.
 */
@Injectable()
export class EtfPriceService {
  private readonly logger = new Logger(EtfPriceService.name);
  private readonly base = 'https://query1.finance.yahoo.com/v8/finance/chart';
  private readonly headers = { 'User-Agent': 'Mozilla/5.0 (compatible; Badlen/1.0)' };

  async getQuote(yahooSymbol: string): Promise<EtfQuote | null> {
    const data = await fetchJson<YahooChart>(
      `${this.base}/${encodeURIComponent(yahooSymbol)}?interval=1d&range=5d`,
      { headers: this.headers, source: YAHOO },
    );
    const meta = data?.chart?.result?.[0]?.meta;
    const price = quotedPrice(meta?.regularMarketPrice);
    const currency = quotedCurrency(meta?.currency);
    if (price === null || currency === null) {
      this.logger.debug(
        `Yahoo has no usable quote for ${yahooSymbol}: ${JSON.stringify(meta ?? null)}`,
      );
      return null;
    }
    return { price, currency };
  }

  /**
   * Daily closes over a range (e.g. "1y", "2y", "max") for backfilling price history,
   * with the currency the symbol is quoted in, the same `meta.currency` getQuote
   * reads.
   *
   * `retryBudgetMs` is how long the call may wait out a refusal Yahoo states itself,
   * for the same reason the CoinGecko chart takes one: the backfill asks per symbol.
   */
  async getHistory(yahooSymbol: string, range = '1y', retryBudgetMs = 0): Promise<EtfHistory> {
    const data = await fetchJson<YahooChart>(
      `${this.base}/${encodeURIComponent(yahooSymbol)}?interval=1d&range=${range}`,
      { headers: this.headers, source: YAHOO, retryBudgetMs },
    );
    const res = data?.chart?.result?.[0];
    const currency = quotedCurrency(res?.meta?.currency);
    const stamps = res?.timestamp;
    if (currency === null || !Array.isArray(stamps)) return { currency, points: [] };
    const closes = Array.isArray(res?.indicators?.quote?.[0]?.close)
      ? (res.indicators.quote[0].close as unknown[])
      : [];
    const points: HistoryPoint[] = [];
    for (let i = 0; i < stamps.length; i++) {
      const stamp = stamps[i];
      const close = quotedPrice(closes[i]);
      if (close === null || typeof stamp !== 'number' || !Number.isFinite(stamp)) continue;
      points.push({ date: ymd(new Date(stamp * 1000)), close });
    }
    return { currency, points };
  }
}
