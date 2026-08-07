import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

/** recharts measures its container, and jsdom lays nothing out. See Evolution.test.tsx. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 288, top: 0, left: 0, right: 640, bottom: 288, x: 0, y: 0 }) as DOMRect;

const { AccountsV2 } = await import('./AccountsV2');
const i18n = (await import('../i18n')).default;

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'PEA Boursobank',
    type: 'pea',
    institution: 'Boursobank',
    assetClass: 'equities',
    valueEur: '8000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    priceAsOf: null,
    balanceAsOf: null,
    unpricedHoldings: 0,
    pricedHoldings: 2,
    ...over,
  };
}

/** Two asset categories and one debt, so the split under "Actifs" can be asserted. */
const ACCOUNTS = [
  account({}),
  account({ id: 'acc-2', name: 'Linxea AV', type: 'av', valueEur: '2000.00' }),
  account({
    id: 'acc-3',
    name: 'Livret A',
    type: 'savings',
    assetClass: 'cash',
    valueEur: '5000.00',
  }),
  account({
    id: 'acc-4',
    name: 'Prêt immobilier',
    type: 'loan',
    assetClass: 'other',
    valueEur: '-40000.00',
  }),
];

const DASHBOARD = {
  window: '1m',
  category: 'all',
  netWorth: { gross: '15000.00', liabilities: '40000.00', net: '-25000.00' },
  pricing: { pricedHoldings: 4, unpricedHoldings: 0, asOf: null },
  accounts: [],
  series: [
    { date: '2026-06-30', net: '-26000.00', gross: '14000.00', incomplete: false },
    { date: '2026-07-31', net: '-25000.00', gross: '15000.00', incomplete: false },
  ],
  seriesGap: null,
  seriesAssumption: null,
  change: { startValue: '-26000', endValue: '-25000', contributions: '0', abs: '1000', pct: 3.8 },
  changeGross: {
    startValue: '14000',
    endValue: '15000',
    contributions: '0',
    abs: '1000',
    pct: 7.1,
  },
};

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/comptes-v2" element={<AccountsV2 />} />
          <Route path="/comptes-v2/:category" element={<AccountsV2 />} />
          <Route path="/comptes-v2/:category/:tab" element={<AccountsV2 />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * react-query settles on a macrotask, which `act` alone never lets through, and this
 * screen waits on two queries: one tick per query, plus one for the render they cause.
 */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el, { button: 0 });
  });
  await settle();
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('La page Comptes V2', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/accounts') ? ACCOUNTS : DASHBOARD),
    );
  });

  it('montre le graphe patrimoine et ses periodes au-dessus des categories', async () => {
    renderAt('/comptes-v2');
    await settle();

    // The shared card, and not a second drawing of the same figures: the gross/net
    // switch and the seven windows are what identify it.
    expect(screen.getByRole('button', { name: /Patrimoine net/ })).toBeTruthy();
    for (const label of ['24h', '7J', '1M', '3M', 'YTD', '1A', 'Tout']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
  });

  it('range les categories d actifs sous Actifs, et la dette en dehors', async () => {
    renderAt('/comptes-v2');
    await settle();

    const assets = screen.getByRole('heading', { name: 'Actifs', level: 2 });
    const liabilities = screen.getByRole('heading', { name: 'Passifs', level: 2 });
    const cardsUnder = (heading: HTMLElement) =>
      [...heading.parentElement!.querySelectorAll('a')].map((a) => a.textContent ?? '');

    expect(cardsUnder(assets).some((c) => c.includes('Actions & Fonds'))).toBe(true);
    expect(cardsUnder(assets).some((c) => c.includes('Livrets'))).toBe(true);
    // The one thing that must never be counted as something the reader owns.
    expect(cardsUnder(assets).some((c) => c.includes('Prêts'))).toBe(false);
    expect(cardsUnder(liabilities).some((c) => c.includes('Prêts'))).toBe(true);
  });

  it('dit sur la carte, avant tout clic, ce que la categorie pese et combien elle en tient', async () => {
    renderAt('/comptes-v2');
    await settle();

    const card = screen.getByRole('link', { name: /Actions & Fonds/ });
    // 8 000 + 2 000, and the two accounts that make it up.
    expect(card.textContent).toContain('10\u202f000,00');
    expect(card.textContent).toContain('2 comptes');
    // Its share of the assets, which the debt is not part of: 10 000 / 15 000.
    expect(card.textContent).toMatch(/67\s%\sdes actifs/);
  });

  it('ouvre la categorie au clic et liste ses comptes avec leur montant', async () => {
    renderAt('/comptes-v2');
    await settle();

    await click(screen.getByRole('link', { name: /Actions & Fonds/ }));

    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain('PEA Boursobank');
    expect(panel.textContent).toContain('8\u202f000,00');
    expect(panel.textContent).toContain('Linxea AV');
    expect(panel.textContent).toContain('2\u202f000,00');
    // And nothing from another category.
    expect(panel.textContent).not.toContain('Livret A');
  });

  it('nomme les cinq onglets et n en remplit qu un', async () => {
    renderAt('/comptes-v2/investissement/actifs');
    await settle();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Actifs',
      'Performance',
      'Analyse',
      'Transactions',
      'Distribution',
    ]);
    expect(screen.getByRole('tab', { name: 'Actifs' }).getAttribute('aria-selected')).toBe('true');
  });

  it('laisse un onglet non construit dire ce qu il montrera, sans rien dessiner', async () => {
    renderAt('/comptes-v2/investissement/analyse');
    await settle();

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain("Cet onglet n'est pas encore construit");
    expect(panel.textContent).toContain('exposition sectorielle');
    // No drawing at all, rather than one that would mean nothing.
    expect(panel.querySelector('svg')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Analyse' }).getAttribute('aria-selected')).toBe('true');
  });

  it('ramene a la liste des categories sans passer par le bouton du navigateur', async () => {
    renderAt('/comptes-v2/investissement/actifs');
    await settle();

    await click(screen.getByRole('link', { name: 'Retour aux catégories' }));

    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Livrets/ })).toBeTruthy();
  });

  it('renvoie a la liste plutot que de rendre une categorie qui n existe pas', async () => {
    renderAt('/comptes-v2/nimportequoi/actifs');
    await settle();

    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
  });
});
