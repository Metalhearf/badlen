import { Injectable } from '@nestjs/common';
import { fetchJson } from './http';

interface YahooChart {
  chart: {
    result?: Array<{
      meta: { regularMarketPrice?: number; currency?: string; symbol?: string };
      timestamp?: number[];
      indicators: { quote: Array<{ close?: (number | null)[] }> };
    }>;
    error?: unknown;
  };
}

export interface EtfQuote {
  price: number;
  currency: string;
}

export interface HistoryPoint {
  date: string; // YYYY-MM-DD
  close: number;
}

/**
 * Closes always travel with the currency they are quoted in. They used to be
 * returned bare, and the caller storing them assumed EUR: a US listing's dollars
 * and an LSE listing's pence were written to price history labelled EUR, and the
 * valuation — which selects EUR rows — took them for euros.
 */
export interface EtfHistory {
  currency: string;
  points: HistoryPoint[];
}

/**
 * ETF / stock prices from Yahoo Finance's public chart endpoint (keyless).
 * Unofficial endpoint: fine for personal self-hosted use, documented in the README.
 */
@Injectable()
export class EtfPriceService {
  private readonly base = 'https://query1.finance.yahoo.com/v8/finance/chart';
  private readonly headers = { 'User-Agent': 'Mozilla/5.0 (compatible; Badlen/1.0)' };

  async getQuote(yahooSymbol: string): Promise<EtfQuote | null> {
    const data = await fetchJson<YahooChart>(
      `${this.base}/${encodeURIComponent(yahooSymbol)}?interval=1d&range=5d`,
      { headers: this.headers },
    ).catch(() => null);
    const meta = data?.chart.result?.[0]?.meta;
    if (!meta?.regularMarketPrice) return null;
    return { price: meta.regularMarketPrice, currency: meta.currency ?? 'EUR' };
  }

  /**
   * Daily closes over a range (e.g. "1y", "2y", "max") for backfilling price history,
   * with the currency the symbol is quoted in — the same `meta.currency` getQuote
   * reads, which this used to drop on the floor.
   */
  async getHistory(yahooSymbol: string, range = '1y'): Promise<EtfHistory> {
    const data = await fetchJson<YahooChart>(
      `${this.base}/${encodeURIComponent(yahooSymbol)}?interval=1d&range=${range}`,
      { headers: this.headers },
    ).catch(() => null);
    const res = data?.chart.result?.[0];
    const currency = res?.meta.currency ?? 'EUR';
    if (!res?.timestamp) return { currency, points: [] };
    const closes = res.indicators.quote[0]?.close ?? [];
    const points: HistoryPoint[] = [];
    for (let i = 0; i < res.timestamp.length; i++) {
      const close = closes[i];
      if (close === null || close === undefined) continue;
      points.push({ date: new Date(res.timestamp[i]! * 1000).toISOString().slice(0, 10), close });
    }
    return { currency, points };
  }
}
