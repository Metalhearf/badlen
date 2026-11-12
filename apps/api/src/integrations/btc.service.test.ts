import { describe, it, expect, vi, afterEach } from 'vitest';
import { BtcService } from './btc.service';
import { SourceUnavailableError } from './http';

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

  it('asks the next explorer when one answers no usable balance, and never reads one', async () => {
    const good = {
      chain_stats: { funded_txo_sum: 5_000, spent_txo_sum: 0, tx_count: 1 },
      mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
    };
    for (const nonsense of [
      {},
      { chain_stats: { funded_txo_sum: 'many', spent_txo_sum: 0 } },
      { chain_stats: { funded_txo_sum: 1, spent_txo_sum: 2 } },
    ]) {
      const fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => nonsense })
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => good });
      vi.stubGlobal('fetch', fetch);
      const res = await svc.getBalance('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa');
      expect(res.source).toBe('https://blockstream.info/api');
      expect(res.balances[0]!.quantity).toBe('0.00005000');

      mockFetchOnce(nonsense);
      await expect(svc.getBalance('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa')).rejects.toBeInstanceOf(
        SourceUnavailableError,
      );
    }
  });

  it('rejects an invalid address without calling the network', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    await expect(svc.getBalance('not-an-address')).rejects.toThrow(/invalide/);
    expect(spy).not.toHaveBeenCalled();
  });
});
