import { Injectable, BadRequestException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { fetchJson, firstOk } from './http';
import type { ChainBalanceResult } from './chain.types';
import { msgWith } from '../common/errors';

interface EsploraAddress {
  chain_stats: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
  mempool_stats: { funded_txo_sum: number; spent_txo_sum: number };
}

const SATS_PER_BTC = 1e8;
// Legacy (1...), P2SH (3...) and bech32 (bc1...) addresses.
const BTC_ADDRESS = /^(bc1[a-z0-9]{6,90}|[13][a-km-zA-HJ-NP-Z1-9]{25,39})$/;

/** BTC balance from Esplora-compatible explorers: mempool.space, then blockstream.info. */
@Injectable()
export class BtcService {
  private readonly hosts = ['https://mempool.space/api', 'https://blockstream.info/api'];

  async getBalance(address: string): Promise<ChainBalanceResult> {
    if (!BTC_ADDRESS.test(address)) {
      throw new BadRequestException(msgWith('chain.invalidBtcAddress', address));
    }
    const { data, host } = await firstOk(
      'mempool.space / blockstream.info',
      this.hosts.map((host) => async () => ({
        host,
        data: await fetchJson<EsploraAddress>(`${host}/address/${address}`),
      })),
    );

    const s = data.chain_stats;
    const confirmedSats = s.funded_txo_sum - s.spent_txo_sum;
    const quantity = new Decimal(confirmedSats).div(SATS_PER_BTC).toFixed(8);

    return {
      chain: 'BTC',
      address,
      source: host,
      balances: [{ symbol: 'BTC', name: 'Bitcoin', coingeckoId: 'bitcoin', quantity }],
    };
  }
}
