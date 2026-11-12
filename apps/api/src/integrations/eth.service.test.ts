import { describe, it, expect, vi, afterEach } from 'vitest';
import { EthService } from './eth.service';
import { SourceUnavailableError } from './http';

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

  it('asks the next endpoint when one answers a balance that is not hex, and never reads one', async () => {
    const rpc = (result: unknown) => ({
      ok: true,
      status: 200,
      json: async () => ({ jsonrpc: '2.0', id: 1, result }),
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(rpc('lots'))
      .mockResolvedValueOnce(rpc(12))
      .mockResolvedValueOnce(rpc('0xde0b6b3a7640000'));
    vi.stubGlobal('fetch', fetch);
    const res = await svc.getBalance('0x000000000000000000000000000000000000dEaD');
    expect(res.balances[0]!.quantity).toBe('1.000000000000000000');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(rpc('0x')));
    await expect(
      svc.getBalance('0x000000000000000000000000000000000000dEaD'),
    ).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it('reads a token Moralis lists below zero as an answer it cannot use', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          result: [
            {
              symbol: 'ZZT',
              name: 'Test token',
              balance: '-5',
              decimals: 0,
              token_address: '0x' + '1'.repeat(40),
            },
          ],
        }),
      }),
    );
    await expect(
      svc.getBalance('0x000000000000000000000000000000000000dEaD', { moralisKey: 'k' }),
    ).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  it('leaves out a token holding more units than a line can', async () => {
    const tok = (symbol: string, balance: string) => ({
      symbol,
      name: symbol,
      balance,
      decimals: 0,
      token_address: '0x' + '2'.repeat(40),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ result: [tok('HUGE', '1' + '0'.repeat(40)), tok('FINE', '7')] }),
      }),
    );
    const res = await svc.getBalance('0x000000000000000000000000000000000000dEaD', {
      moralisKey: 'k',
    });
    expect(res.balances.map((b) => b.symbol)).toEqual(['FINE']);
  });

  it('rejects an invalid address', async () => {
    await expect(svc.getBalance('0xnope')).rejects.toThrow(/invalide/);
  });
});
