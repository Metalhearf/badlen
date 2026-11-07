import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fetchJson, quotedPrice, SourceUnavailableError, SOURCE_TIMEOUT_MS } from './http';
import type { AppConfig } from '../config/configuration';
import { ymd } from '../common/date-utc';

/** The name this source answers under, in logs and in what the reader is told. */
export const COINGECKO = 'CoinGecko';
export const BINANCE = 'Binance';

/**
 * The whole Binance pagination budget, for one asset. Forty pages at the
 * per-request timeout would be eight minutes on a single coin, and the nightly
 * backfill walks every asset in turn. Binance is an opportunistic source of
 * long history, never the only one, so it is cut off rather than waited on.
 */
const BINANCE_BUDGET_MS = 45_000;
const BINANCE_MAX_PAGES = 40;

/**
 * One outbound `simple/price` call and everyone it answers for.
 *
 * `ids` is still being filled while the batch waits its turn, so it is a set and not a
 * list: a caller arriving behind another adds its coins to the same request rather than
 * opening a second one. `resolve` hands the whole answer to every member, and each
 * reads its own coins out of it.
 */
interface PriceBatch {
  ids: Set<string>;
  answer: Promise<Record<string, number>>;
  resolve: (answer: Promise<Record<string, number>>) => void;
}

/**
 * What a Binance walk brings back: the days it got, and the outage that stopped it
 * when one did. `outage: null` with an empty list means the pair has no history,
 * which is an answer; a list plus an outage means the depth is short for a reason.
 */
export interface BinanceHistory {
  points: Array<{ date: string; price: number }>;
  outage: SourceUnavailableError | null;
}

/** A batch nobody has called yet, whose answer is adopted from the call that carries it. */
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
  /** The quote call that is out, or null when the source is free to be asked. */
  private inFlight: Promise<void> | null = null;
  /** The coins asked for while it was out, which go together when it comes back. */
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
   * Prices for the coins CoinGecko knows. Throws SourceUnavailableError when
   * CoinGecko is unreachable; a coin it answers about without a usable number is
   * left out of the map, so the caller stores nothing rather than storing a zero.
   *
   * Asks that overlap in time travel together: one call is out at a time, and every
   * ask arriving while it is out joins the next one.
   *
   * The refresh button holds each line to its own wait, deliberately, because two lines
   * are two prices. What a line cannot know is that five neighbours share its provider:
   * six crypto rows clicked down a column were six distinct requests, and keyless
   * CoinGecko serves five a minute, so the sixth met a refusal that then covered the
   * whole minute for every coin. This endpoint takes a list, so they become one request
   * rather than a queue: grouping costs a row nothing, pacing would have cost it the
   * seconds the reader is watching.
   *
   * A member reads only the ids it asked for, and a call that failed throws into all of
   * them, so no row is answered from a neighbour's coin and none fails in silence.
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

  /** The batch this ask belongs to: the one in flight is closed, so it is the next one. */
  private batched(ids: string[]): Promise<Record<string, number>> {
    if (this.inFlight === null) return this.send(ids);
    this.waiting ??= pendingBatch();
    for (const id of ids) this.waiting.ids.add(id);
    return this.waiting.answer;
  }

  /** Make the call, and hand the gate to whoever queued behind it. */
  private send(ids: string[]): Promise<Record<string, number>> {
    const answer = this.fetchPricesEur(ids);
    // Handed on synchronously when this settles: an ask arriving in between must find
    // the gate shut and queue, rather than opening a second call beside the queued one.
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

  /**
   * Daily EUR price history for a coin (free tier caps at ~365 days). Throws
   * SourceUnavailableError rather than answering an empty history, which the
   * caller could not tell from a coin CoinGecko has no chart for.
   *
   * One coin per request: the endpoint takes a single id, so a portfolio is a walk
   * and not a batch, unlike `getCryptoPricesEur` above. Keyless, CoinGecko refuses
   * the sixth distinct call inside a minute and states how long it wants; a caller
   * nobody is waiting for hands a `retryBudgetMs` and gets the history anyway.
   */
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
    });
    if (!Array.isArray(data.prices)) return [];
    // Keep one point per day (the CoinGecko daily series already is), latest wins.
    const byDay = new Map<string, number>();
    for (const row of data.prices as unknown[]) {
      if (!Array.isArray(row)) continue;
      const [ts, raw] = row as [unknown, unknown];
      const price = quotedPrice(raw);
      if (price === null || typeof ts !== 'number' || !Number.isFinite(ts)) continue;
      byDay.set(ymd(new Date(ts)), price);
    }
    return [...byDay.entries()].map(([date, price]) => ({ date, price }));
  }

  /**
   * Long daily EUR history from Binance klines (paginated), reaching back further than the
   * CoinGecko free tier. BTCEUR and ETHEUR both start 2020-01-03, LTCEUR 2020-11-06,
   * SOLEUR 2021-05-28, which is the day each pair opened rather than a limit of the
   * endpoint.
   *
   * Best-effort by design: a page that fails or a budget that runs out stops the
   * walk and keeps what came back, because the caller falls back to CoinGecko
   * when nothing did. What it never does is run for minutes on a dead socket.
   *
   * The outage travels back with the points rather than replacing them, and that is
   * the whole reason this method does not simply throw. A walk cut short by a dead
   * socket and a walk that reached the beginning of the pair look identical from the
   * length of the list, and the difference is the difference between a curve that is
   * short because the coin is young and a curve that is short because a source was
   * down. The caller keeps what came back, falls back if nothing did, and says which
   * of the two happened.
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
        // A budget that ran out is not the source failing, it is us stopping it, and
        // it is still a history that came back short for a reason worth naming.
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
      if (data.length === 0) break;
      for (const k of data) {
        const price = quotedPrice(parseFloat(k[4]));
        if (price === null) continue;
        out.push({ date: ymd(new Date(k[0])), price });
      }
      if (data.length < 1000) break;
      start = data[data.length - 1]![0] + 86_400_000;
    }
    return { points: out, outage: null };
  }
}
