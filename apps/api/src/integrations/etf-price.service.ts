import { Injectable, Logger } from '@nestjs/common';
import { absentOn404, fetchJson, quotedCurrency, quotedDay, quotedPrice } from './http';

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
 * Closes travel with their currency, or a caller would store dollars and pence as EUR.
 * When Yahoo states none, `points` is empty rather than left for the caller to guess.
 */
export interface EtfHistory {
  currency: string | null;
  points: HistoryPoint[];
}

export const YAHOO = 'Yahoo Finance';

/**
 * ETF / stock prices from Yahoo Finance's keyless, unofficial chart endpoint. An outage
 * throws, "no quote" means Yahoo has nothing: a wrong ticker, not a line to freeze.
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
    ).catch(absentOn404);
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

  /** Daily closes over a range ("1y", "max"...) for backfilling, with their currency. */
  async getHistory(yahooSymbol: string, range = '1y', retryBudgetMs = 0): Promise<EtfHistory> {
    const data = await fetchJson<YahooChart>(
      `${this.base}/${encodeURIComponent(yahooSymbol)}?interval=1d&range=${range}`,
      { headers: this.headers, source: YAHOO, retryBudgetMs },
    ).catch(absentOn404);
    const res = data?.chart?.result?.[0];
    const currency = quotedCurrency(res?.meta?.currency);
    const stamps = res?.timestamp;
    if (currency === null || !Array.isArray(stamps)) return { currency, points: [] };
    const closes = Array.isArray(res?.indicators?.quote?.[0]?.close)
      ? (res.indicators.quote[0].close as unknown[])
      : [];
    const points: HistoryPoint[] = [];
    for (let i = 0; i < stamps.length; i++) {
      const stamp: unknown = stamps[i];
      const close = quotedPrice(closes[i]);
      const date = typeof stamp === 'number' ? quotedDay(stamp * 1000) : null;
      if (close === null || date === null) continue;
      points.push({ date, close });
    }
    return { currency, points };
  }
}
