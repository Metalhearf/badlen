import { describe, it, expect, vi, afterEach } from 'vitest';
import { EthService } from './eth.service';

const svc = new EthService();

afterEach(() => vi.unstubAllGlobals());

describe('EthService', () => {
  it('converts wei to ETH from a public RPC', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        // 0xde0b6b3a7640000 = 1e18 wei = exactly 1 ETH.
        json: async () => ({ jsonrpc: '2.0', id: 1, result: '0xde0b6b3a7640000' }),
      }),
    );
    const res = await svc.getBalance('0x000000000000000000000000000000000000dEaD');
    expect(res.balances[0]).toMatchObject({ symbol: 'ETH', coingeckoId: 'ethereum' });
    expect(res.balances[0]!.quantity).toBe('1.000000000000000000');
  });

  it('rejects an invalid address', async () => {
    await expect(svc.getBalance('0xnope')).rejects.toThrow(/invalide/);
  });
});
