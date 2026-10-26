import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, post, put } = await import('../../test/doubles/api');
const { QuotesCard } = await import('./QuotesCard');

const today = new Date().toISOString().slice(0, 10);
const LINES = [
  {
    key: 'isin:ZZAIRSOLIDE9',
    name: 'Air Solide',
    kind: 'stock',
    isin: 'ZZAIRSOLIDE9',
    symbol: 'ASOL',
    sources: ['Yahoo Finance'],
    forced: false,
    priceDate: '2026-01-05',
    price: 151.2,
    failure: { reason: 'status', at: '2026-01-26T02:00:00.000Z' },
    holders: 2,
  },
  {
    key: 'isin:ZZPRUDENT012',
    name: 'Fonds Multisupport Prudent',
    kind: 'fund',
    isin: 'ZZPRUDENT012',
    symbol: null,
    sources: [],
    forced: false,
    priceDate: today,
    price: 150,
    failure: null,
    holders: 1,
  },
];

const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

describe('Prices and sources', () => {
  let root: HTMLElement;
  const rows = () => [...root.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '');
  const button = (label: string) =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  beforeEach(async () => {
    get.mockReset();
    get.mockResolvedValue(LINES);
    post.mockReset();
    put.mockReset();
    await act(() => i18n.changeLanguage('fr'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root = render(
      <QueryClientProvider client={qc}>
        <QuotesCard />
      </QueryClientProvider>,
    ).container;
    await settle();
  });

  it('says which line is late, in words, with why its last fetch failed', () => {
    const [share, fund] = rows();
    expect(share).toContain('En retard');
    expect(share).toContain('symbole refusé ou inconnu');
    expect(share).toContain('2 détenteurs');
    expect(fund).toContain('À jour');
    expect(fund).toContain('Saisi à la main');
  });

  it('keeps only the late lines when asked', async () => {
    await act(async () => root.querySelector<HTMLElement>('[role=switch]')!.click());
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain('Air Solide');
  });

  it('fetches a line again by its key, and offers no fetch where nothing can', async () => {
    await act(async () => button('Relancer le cours de Air Solide').click());
    expect(post).toHaveBeenCalledWith('/admin/quotes/refresh', { key: 'isin:ZZAIRSOLIDE9' });
    expect(button('Relancer le cours de Fonds Multisupport Prudent')).toBeNull();
  });

  it('forces a symbol with its place', async () => {
    await act(async () => button('Corriger le cours de Air Solide').click());
    const field = document.querySelector<HTMLInputElement>('#quote-symbol')!;
    expect(field.value).toBe('ASOL');
    fireEvent.change(field, { target: { value: 'ASOL.PA' } });
    await act(async () => fireEvent.submit(field.form!));
    expect(put).toHaveBeenCalledWith('/admin/quotes/symbol', {
      key: 'isin:ZZAIRSOLIDE9',
      symbol: 'ASOL.PA',
    });
    // A share with a source takes no price typed by hand: the next fetch would replace it.
    expect(document.querySelector('#quote-price')).toBeNull();
  });

  it('files a dated price, in euros, for a line no source prices', async () => {
    await act(async () => button('Corriger le cours de Fonds Multisupport Prudent').click());
    fireEvent.change(document.querySelector('#quote-date')!, { target: { value: '31/12/2025' } });
    const price = document.querySelector<HTMLInputElement>('#quote-price')!;
    fireEvent.change(price, { target: { value: '152,35' } });
    await act(async () => fireEvent.submit(price.form!));
    expect(post).toHaveBeenCalledWith('/admin/quotes/price', {
      key: 'isin:ZZPRUDENT012',
      date: '2025-12-31',
      price: '152.35',
    });
  });
});
