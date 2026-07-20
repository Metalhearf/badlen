import { describe, it, expect, vi, afterEach } from 'vitest';
import { BtcService } from './btc.service';

const svc = new BtcService();

function mockFetchOnce(body: unknown, ok = true) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => body }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('BtcService', () => {
  it('computes confirmed balance from txo sums', async () => {
    mockFetchOnce({
      chain_stats: { funded_txo_sum: 10_000_000, spent_txo_sum: 332_000, tx_count: 4 },
      mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
    });
    const res = await svc.getBalance('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa');
    expect(res.balances[0]).toMatchObject({ symbol: 'BTC', coingeckoId: 'bitcoin' });
    expect(res.balances[0]!.quantity).toBe('0.09668000');
  });

  it('rejects an invalid address without calling the network', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    await expect(svc.getBalance('not-an-address')).rejects.toThrow(/invalide/);
    expect(spy).not.toHaveBeenCalled();
  });
});
