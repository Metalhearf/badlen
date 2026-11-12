import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { fetchJson, firstOk } from './http';
import { refuseMalformedAddress, type ChainBalanceResult } from './chain.types';

interface EsploraAddress {
  chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number; tx_count: number };
  mempool_stats: { funded_txo_sum: number; spent_txo_sum: number };
}

const SATS_PER_BTC = 1e8;

/** BTC balance from Esplora-compatible explorers: mempool.space, then blockstream.info. */
@Injectable()
export class BtcService {
  private readonly hosts = ['https://mempool.space/api', 'https://blockstream.info/api'];

  async getBalance(address: string): Promise<ChainBalanceResult> {
    refuseMalformedAddress('BTC', address);
    const { confirmedSats, host } = await firstOk(
      'mempool.space / blockstream.info',
      this.hosts.map((host) => async () => {
        const data = await fetchJson<EsploraAddress>(`${host}/address/${address}`);
        const s = data.chain_stats;
        const confirmedSats = (s?.funded_txo_sum ?? NaN) - (s?.spent_txo_sum ?? NaN);
        // Read here, so an explorer answering nonsense hands over to the next one.
        if (!Number.isSafeInteger(confirmedSats) || confirmedSats < 0) {
          throw new Error(`${host} answered no usable balance`);
        }
        return { host, confirmedSats };
      }),
    );

    const quantity = new Decimal(confirmedSats).div(SATS_PER_BTC).toFixed(8);

    return {
      chain: 'BTC',
      address,
      source: host,
      balances: [{ symbol: 'BTC', name: 'Bitcoin', coingeckoId: 'bitcoin', quantity }],
    };
  }
}
