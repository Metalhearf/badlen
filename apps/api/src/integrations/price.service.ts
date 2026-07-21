import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fetchJson } from './http';
import type { AppConfig } from '../config/configuration';

/** Crypto prices in EUR from CoinGecko. Uses the free Demo key if configured. */
@Injectable()
export class PriceService {
  private readonly demoKey?: string;

  constructor(config: ConfigService<AppConfig, true>) {
    this.demoKey = config.get('COINGECKO_DEMO_KEY', { infer: true });
  }

  async getCryptoPricesEur(coingeckoIds: string[]): Promise<Record<string, number>> {
    const ids = [...new Set(coingeckoIds)].filter(Boolean);
    if (ids.length === 0) return {};

    const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=eur`;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.demoKey) headers['x-cg-demo-api-key'] = this.demoKey;

    const data = await fetchJson<Record<string, { eur: number }>>(url, { headers });
    return Object.fromEntries(Object.entries(data).map(([id, v]) => [id, v.eur]));
  }

  /** Daily EUR price history for a coin (free tier caps at ~365 days). */
  async getMarketChartEur(
    coingeckoId: string,
    days = 365,
  ): Promise<Array<{ date: string; price: number }>> {
    const url = `https://api.coingecko.com/api/v3/coins/${coingeckoId}/market_chart?vs_currency=eur&days=${days}&interval=daily`;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.demoKey) headers['x-cg-demo-api-key'] = this.demoKey;

    const data = await fetchJson<{ prices: [number, number][] }>(url, { headers }).catch(
      () => null,
    );
    if (!data?.prices) return [];
    // Keep one point per day (the CoinGecko daily series already is), latest wins.
    const byDay = new Map<string, number>();
    for (const [ts, price] of data.prices) {
      byDay.set(new Date(ts).toISOString().slice(0, 10), price);
    }
    return [...byDay.entries()].map(([date, price]) => ({ date, price }));
  }

  /**
   * Long daily EUR history from Binance klines (paginated), reaching back further than the
   * CoinGecko free tier. Binance EUR pairs (e.g. BTCEUR, ETHEUR) start around 2019.
   */
  async getBinanceDailyEur(
    symbol: string,
    sinceMs = Date.UTC(2017, 0, 1),
  ): Promise<Array<{ date: string; price: number }>> {
    const out: Array<{ date: string; price: number }> = [];
    let start = sinceMs;
    for (let i = 0; i < 40; i++) {
      const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1d&startTime=${start}&limit=1000`;
      const data = await fetchJson<Array<[number, string, string, string, string]>>(url, {}).catch(
        () => null,
      );
      if (!data || data.length === 0) break;
      for (const k of data) {
        out.push({ date: new Date(k[0]).toISOString().slice(0, 10), price: parseFloat(k[4]) });
      }
      if (data.length < 1000) break;
      start = data[data.length - 1]![0] + 86_400_000;
    }
    return out;
  }
}
