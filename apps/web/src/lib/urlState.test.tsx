import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, MemoryRouter, RouterProvider, useLocation } from 'react-router';
import { useUrlChoice, useUrlPeriod } from './urlState';
import type { Period } from './period';

afterEach(cleanup);

function at(url: string) {
  let search = '';
  function Probe() {
    search = useLocation().search;
    return null;
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>
      {children}
      <Probe />
    </MemoryRouter>
  );
  return { wrapper, search: () => search };
}

const SLUGS = { pie: 'anneau', treemap: 'mosaique' } as const;
const FALLBACK: Period<'1m' | '1y'> = { kind: 'window', window: '1m' };

describe('useUrlChoice', () => {
  it('reads a deep link, writes its slug, and leaves the default out', () => {
    const { wrapper, search } = at('/?vue=mosaique&x=1');
    const { result } = renderHook(() => useUrlChoice('vue', SLUGS, 'pie'), { wrapper });
    expect(result.current[0]).toBe('treemap');
    act(() => result.current[1]('pie'));
    expect(result.current[0]).toBe('pie');
    expect(search()).toBe('?x=1');
    act(() => result.current[1]('treemap'));
    expect(search()).toBe('?x=1&vue=mosaique');
  });

  it('ignores a value it never writes', () => {
    const { wrapper } = at('/?vue=treemap');
    const { result } = renderHook(() => useUrlChoice('vue', SLUGS, 'pie'), { wrapper });
    expect(result.current[0]).toBe('pie');
  });

  it('replaces the entry instead of pushing one', () => {
    let set: (v: 'pie' | 'treemap') => void = () => {};
    function Card() {
      set = useUrlChoice('vue', SLUGS, 'pie')[1];
      return null;
    }
    const router = createMemoryRouter([{ path: '/', element: <Card /> }]);
    render(<RouterProvider router={router} />);
    act(() => set('treemap'));
    expect(router.state.historyAction).toBe('REPLACE');
    expect(router.state.location.search).toBe('?vue=mosaique');
  });
});

describe('useUrlPeriod', () => {
  it('reads a window, a range, and drops a reversed or unknown one', () => {
    const cases: [string, Period<'1m' | '1y'>][] = [
      ['/?periode=1y', { kind: 'window', window: '1y' }],
      ['/?du=2026-01-01&au=2026-03-31', { kind: 'range', from: '2026-01-01', to: '2026-03-31' }],
      ['/?du=2026-03-31&au=2026-01-01', FALLBACK],
      ['/?du=2026-02-31&au=2026-03-01', FALLBACK],
      ['/?periode=24h', FALLBACK],
    ];
    for (const [url, expected] of cases) {
      const { result } = renderHook(() => useUrlPeriod(['1m', '1y'], FALLBACK), {
        wrapper: at(url).wrapper,
      });
      expect(result.current[0]).toEqual(expected);
      cleanup();
    }
  });

  it('writes a range as two days and clears it for the default', () => {
    const { wrapper, search } = at('/?periode=1y');
    const { result } = renderHook(() => useUrlPeriod(['1m', '1y'], FALLBACK), { wrapper });
    act(() => result.current[1]({ kind: 'range', from: '2026-01-01', to: '2026-02-01' }));
    expect(search()).toBe('?du=2026-01-01&au=2026-02-01');
    act(() => result.current[1](FALLBACK));
    expect(search()).toBe('');
  });
});
