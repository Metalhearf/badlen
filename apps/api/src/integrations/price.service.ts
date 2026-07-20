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
}
