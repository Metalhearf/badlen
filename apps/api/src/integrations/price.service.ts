import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  absentOn404,
  fetchJson,
  quotedDay,
  quotedPrice,
  SourceUnavailableError,
  SOURCE_TIMEOUT_MS,
} from './http';
import type { AppConfig } from '../config/configuration';

export const COINGECKO = 'CoinGecko';
export const BINANCE = 'Binance';

/** Binance's whole walk for one coin: an extra source of long history, cut off rather than waited on. */
const BINANCE_BUDGET_MS = 45_000;
const BINANCE_MAX_PAGES = 40;

/** One outbound `simple/price` call; `ids` keeps filling while it waits its turn. */
interface PriceBatch {
  ids: Set<string>;
  answer: Promise<Record<string, number>>;
  resolve: (answer: Promise<Record<string, number>>) => void;
}

/** The days a Binance walk got, and the outage that cut it short, if any. */
export interface BinanceHistory {
  points: Array<{ date: string; price: number }>;
  outage: SourceUnavailableError | null;
}

function pendingBatch(): PriceBatch {
  let resolve!: (answer: Promise<Record<string, number>>) => void;
  const answer = new Promise<Record<string, number>>((ok, fail) => {
    resolve = (from) => from.then(ok, fail);
  });
  return { ids: new Set(), answer, resolve };
}

/** Crypto prices in EUR from CoinGecko. Uses the free Demo key if configured. */
@Injectable()
export class PriceService {
  private readonly logger = new Logger(PriceService.name);
  private readonly demoKey?: string;
  private inFlight: Promise<void> | null = null;
  /** The coins asked for while a call was out; they go together next. */
  private waiting: PriceBatch | null = null;

  constructor(config: ConfigService<AppConfig, true>) {
    this.demoKey = config.get('COINGECKO_DEMO_KEY', { infer: true });
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.demoKey) headers['x-cg-demo-api-key'] = this.demoKey;
    return headers;
  }

  /**
   * Prices for the coins CoinGecko knows; a coin without a usable number is left out.
   * Overlapping asks travel together, one call out at a time: keyless CoinGecko serves five
   * a minute, and six rows refreshed down a column would otherwise lose the whole minute.
   */
  async getCryptoPricesEur(coingeckoIds: string[]): Promise<Record<string, number>> {
    const ids = [...new Set(coingeckoIds)].filter(Boolean);
    if (ids.length === 0) return {};

    const answered = await this.batched(ids);
    const out: Record<string, number> = {};
    for (const id of ids) {
      const price = answered[id];
      if (price !== undefined) out[id] = price;
    }
    return out;
  }

  private batched(ids: string[]): Promise<Record<string, number>> {
    if (this.inFlight === null) return this.send(ids);
    this.waiting ??= pendingBatch();
    for (const id of ids) this.waiting.ids.add(id);
    return this.waiting.answer;
  }

  private send(ids: string[]): Promise<Record<string, number>> {
    const answer = this.fetchPricesEur(ids);
    // Handed on synchronously, so an ask arriving in between queues instead of opening a second call.
    this.inFlight = answer.then(
      () => this.handOver(),
      () => this.handOver(),
    );
    return answer;
  }

  private handOver(): void {
    const waiting = this.waiting;
    this.waiting = null;
    if (!waiting) {
      this.inFlight = null;
      return;
    }
    waiting.resolve(this.send([...waiting.ids]));
  }

  private async fetchPricesEur(ids: string[]): Promise<Record<string, number>> {
    const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids.map(encodeURIComponent).join(',')}&vs_currencies=eur`;
    const data = await fetchJson<Record<string, { eur?: unknown } | null>>(url, {
      headers: this.headers(),
      source: COINGECKO,
    });

    const out: Record<string, number> = {};
    for (const [id, entry] of Object.entries(data ?? {})) {
      const price = quotedPrice(entry?.eur);
      if (price === null) {
        this.logger.warn(`CoinGecko gave no usable EUR price for ${id}: ${JSON.stringify(entry)}`);
        continue;
      }
      out[id] = price;
    }
    return out;
  }

  /** Daily EUR history for one coin (free tier: ~365 days); throws on an outage rather than answering empty. */
  async getMarketChartEur(
    coingeckoId: string,
    days = 365,
    retryBudgetMs = 0,
  ): Promise<Array<{ date: string; price: number }>> {
    const url = `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coingeckoId)}/market_chart?vs_currency=eur&days=${days}&interval=daily`;
    const data = await fetchJson<{ prices?: unknown }>(url, {
      headers: this.headers(),
      source: COINGECKO,
      retryBudgetMs,
    }).catch(absentOn404);
    const prices: unknown = data?.prices;
    if (!Array.isArray(prices)) return [];
    // One point per day, latest wins.
    const byDay = new Map<string, number>();
    for (const row of prices as unknown[]) {
      if (!Array.isArray(row)) continue;
      const [ts, raw] = row as [unknown, unknown];
      const price = quotedPrice(raw);
      const day = quotedDay(ts);
      if (price === null || day === null) continue;
      byDay.set(day, price);
    }
    return [...byDay.entries()].map(([date, price]) => ({ date, price }));
  }

  /**
   * Long daily EUR history from Binance klines, further back than CoinGecko's free tier.
   * Best-effort: a failed page or a spent budget stops the walk and keeps what came back.
   * The outage travels with the points, so a curve short because a source was down is
   * not taken for a young coin.
   */
  async getBinanceDailyEur(
    symbol: string,
    sinceMs = Date.UTC(2017, 0, 1),
  ): Promise<BinanceHistory> {
    const out: Array<{ date: string; price: number }> = [];
    const deadline = Date.now() + BINANCE_BUDGET_MS;
    let start = sinceMs;
    for (let i = 0; i < BINANCE_MAX_PAGES; i++) {
      if (Date.now() >= deadline) {
        this.logger.warn(
          `Binance history for ${symbol} stopped after ${i} page(s): ${BINANCE_BUDGET_MS} ms budget spent`,
        );
        return {
          points: out,
          outage: new SourceUnavailableError(
            BINANCE,
            'timeout',
            `${BINANCE_BUDGET_MS} ms budget spent after ${i} page(s) of ${symbol}`,
          ),
        };
      }
      const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1d&startTime=${start}&limit=1000`;
      let data: Array<[number, string, string, string, string]>;
      try {
        data = await fetchJson<Array<[number, string, string, string, string]>>(url, {
          source: BINANCE,
          timeoutMs: Math.min(SOURCE_TIMEOUT_MS, Math.max(1, deadline - Date.now())),
        });
      } catch (err) {
        this.logger.warn(`Binance history for ${symbol} stopped at page ${i + 1}: ${String(err)}`);
        if (err instanceof SourceUnavailableError) return { points: out, outage: err };
        throw err;
      }
      if (!Array.isArray(data)) {
        const outage = new SourceUnavailableError(BINANCE, 'malformed', `no klines for ${symbol}`);
        return { points: out, outage };
      }
      if (data.length === 0) break;
      for (const k of data) {
        const [open, , , , close] = Array.isArray(k) ? k : [];
        const price = quotedPrice(parseFloat(close as string));
        const date = quotedDay(open);
        if (price === null || date === null) continue;
        out.push({ date, price });
      }
      if (data.length < 1000) break;
      start = data[data.length - 1]![0] + 86_400_000;
    }
    return { points: out, outage: null };
  }
}
