import { describe, it, expect, vi, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { OpenFigiService } from './openfigi.service';

function makeService(): OpenFigiService {
  const config = { get: () => undefined } as unknown as ConfigService;
  return new OpenFigiService(config as never);
}

function mockFigi(data: Array<{ ticker: string; exchCode: string; name?: string }>) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [{ data }] }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('OpenFigiService', () => {
  it('prefers Euronext Paris and maps to a .PA Yahoo symbol', async () => {
    mockFigi([
      { ticker: 'MAPM', exchCode: 'GY', name: 'MSCI World' },
      { ticker: 'CW8', exchCode: 'FP', name: 'MAPPEMONDE MONDE' },
    ]);
    const res = await makeService().resolveIsin('ZZTESTETF018');
    expect(res.yahooSymbol).toBe('CW8.PA');
    expect(res.ticker).toBe('CW8');
  });

  it('rejects a malformed ISIN before any network call', async () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    await expect(makeService().resolveIsin('NOPE')).rejects.toThrow(/ISIN invalide/);
    expect(spy).not.toHaveBeenCalled();
  });

  it('falls back to the first result with no suffix for unknown exchanges', async () => {
    mockFigi([{ ticker: 'BSSL', exchCode: 'US', name: 'Boussole' }]);
    const res = await makeService().resolveIsin('ZZFIGITEST17');
    expect(res.yahooSymbol).toBe('BSSL');
  });
});
