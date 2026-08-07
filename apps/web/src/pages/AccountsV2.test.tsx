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

/** The one line the demo's PEA holds, as GET /positions hands it over. */
const POSITIONS = {
  summary: { unrealized: 0, realized: null, total: null },
  movements: [],
  pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: null },
  positions: [
    {
      id: 'pos-1',
      name: 'iShares Core MSCI World',
      ticker: 'IWDA.AS',
      isin: 'IE00B4L5Y983',
      kind: 'etf',
      accountId: 'acc-1',
      accountName: 'PEA Boursobank',
      accountType: 'pea',
      accountOpenedAt: null,
      quantity: 42.5,
      quantityFromLots: false,
      costBasis: 6000,
      costBasisUnit: 141.17,
      price: 188.14,
      value: 7996,
      priceDate: '2026-08-07',
      worthlessAt: null,
      quoteCurrency: null,
      weight: 53.3,
      gainAbs: 1996,
      gainPct: 33.3,
      feesTotal: null,
      spark: [],
      editable: {
        quantity: '42.5',
        costBasis: '6000',
        feesTotal: null,
        ter: null,
        worthlessAt: null,
        entryDate: null,
      },
    },
    // A line of another account, so filtering to this one can be asserted.
    {
      id: 'pos-2',
      name: 'Amundi CAC 40',
      ticker: null,
      isin: null,
      kind: 'etf',
      accountId: 'acc-2',
      accountName: 'Linxea AV',
      accountType: 'av',
      accountOpenedAt: null,
      quantity: 10,
      quantityFromLots: false,
      costBasis: null,
      costBasisUnit: null,
      price: 200,
      value: 2000,
      priceDate: '2026-08-07',
      worthlessAt: null,
      quoteCurrency: null,
      weight: 13.3,
      gainAbs: null,
      gainPct: null,
      feesTotal: null,
      spark: [],
      editable: {
        quantity: '10',
        costBasis: null,
        feesTotal: null,
        ter: null,
        worthlessAt: null,
        entryDate: null,
      },
    },
  ],
};

/** One dated balance, which is the whole of what a livret carries. */
const BALANCES = [{ id: 'bal-1', date: '2026-07-31', balance: '5000.00', currency: 'EUR' }];

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/comptes-v2" element={<AccountsV2 />} />
          <Route path="/comptes-v2/:category" element={<AccountsV2 />} />
          <Route path="/comptes-v2/:category/:tab" element={<AccountsV2 />} />
          <Route path="/comptes-v2/:category/compte/:accountId" element={<AccountsV2 />} />
          <Route path="/comptes-v2/:category/compte/:accountId/:tab" element={<AccountsV2 />} />
          {/* Where the correction of a line leads. Not rendered: what is asserted is the
              address the account view sends the reader to. */}
          <Route path="/positions" element={<p>positions</p>} />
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

/** The four answers this screen can ask for, told apart by their path. */
function answer(path: string) {
  if (path === '/positions') return POSITIONS;
  if (path.endsWith('/balances')) return BALANCES;
  if (path.startsWith('/accounts')) return ACCOUNTS;
  return DASHBOARD;
}

describe('La page Comptes V2', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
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

/**
 * The level below: one account, on its own five tabs.
 *
 * What these hold the screen to is the shape rather than the drawing: that a compte is
 * an address and not a state, that its first tab lists what that one account holds and
 * nothing of its neighbours, that the way out leads up the path the reader came down,
 * and that a tab this account could never answer is neither drawn nor reachable.
 */
describe('Un compte de Comptes V2', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  const PEA = '/comptes-v2/investissement/compte/acc-1';
  const LIVRET = '/comptes-v2/livret/compte/acc-3';

  it('ouvre le compte au clic sur sa ligne, a une adresse a lui', async () => {
    renderAt('/comptes-v2/investissement/actifs');
    await settle();

    await click(screen.getByRole('link', { name: /PEA Boursobank/ }));

    // The account's own heading, and the category's demoted to the way back.
    expect(screen.getByRole('heading', { name: 'PEA Boursobank', level: 1 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Retour à Actions & Fonds' })).toBeTruthy();
  });

  it('liste dans son premier onglet les lignes de ce compte, et de lui seul', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain('iShares Core MSCI World');
    expect(panel.textContent).toContain('42,5');
    expect(panel.textContent).toContain('7 996,00');
    // The other account's line, which /positions answers with and this tab must not show.
    expect(panel.textContent).not.toContain('Amundi CAC 40');
  });

  it('porte les memes cinq onglets que sa categorie quand il tient des lignes', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Actifs',
      'Performance',
      'Analyse',
      'Transactions',
      'Distribution',
    ]);
  });

  it('laisse un onglet non construit du compte dire ce qu il montrera', async () => {
    renderAt(`${PEA}/performance`);
    await settle();

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain("Cet onglet n'est pas encore construit");
    expect(panel.textContent).toContain('la performance de ce compte');
    expect(panel.querySelector('svg')).toBeNull();
  });

  it('mene a la ligne elle-meme pour la corriger, la ou elle est modifiable', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    const correct = screen.getByRole('link', { name: /^Corriger la ligne iShares/ });
    expect(correct.getAttribute('href')).toBe('/positions?ligne=pos-1');
  });

  it('offre d ajouter une ligne a ce compte, avec ce compte deja choisi', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    const add = screen.getByRole('link', { name: 'Ajouter une ligne' });
    expect(add.getAttribute('href')).toBe('/ajouter/titres?account=acc-1');
  });

  it('cache les deux onglets qu un compte sans lignes ne pourra jamais remplir', async () => {
    renderAt(`${LIVRET}/actifs`);
    await settle();

    // Distribution divides one balance by itself, Analyse reads sectors of securities
    // this account holds none of: neither will ever have an answer here.
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Actifs',
      'Performance',
      'Transactions',
    ]);
  });

  it('ramene au premier onglet une adresse d onglet que ce compte n a pas', async () => {
    renderAt(`${LIVRET}/distribution`);
    await settle();

    expect(screen.getByRole('tab', { name: 'Actifs' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: 'Distribution' })).toBeNull();
  });

  it('montre le solde d un compte qui en porte un, et la façon d en saisir un autre', async () => {
    renderAt(`${LIVRET}/actifs`);
    await settle();

    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).toContain('Solde de ce compte');
    // The dated balance the account carries, correctable where it is listed.
    expect(panel.textContent).toContain('5 000,00');
    expect(screen.getByRole('button', { name: 'Saisir un solde' })).toBeTruthy();
  });

  it('ouvre le formulaire de saisie du solde au clic, pas avant', async () => {
    renderAt(`${LIVRET}/actifs`);
    await settle();

    expect(screen.queryByLabelText('Montant')).toBeNull();
    await click(screen.getByRole('button', { name: 'Saisir un solde' }));
    expect(screen.getByLabelText('Montant')).toBeTruthy();
    expect(screen.getByLabelText('Date')).toBeTruthy();
  });

  it('remonte du compte a sa categorie, puis de la aux categories', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    await click(screen.getByRole('link', { name: 'Retour à Actions & Fonds' }));
    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();

    await click(screen.getByRole('link', { name: 'Retour aux catégories' }));
    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
  });

  it('renvoie a la categorie un compte qui n est pas dans celle qu on demande', async () => {
    // acc-3 is the livret: asked for under Actions & Fonds it must not be drawn there.
    renderAt('/comptes-v2/investissement/compte/acc-3/actifs');
    await settle();

    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Livret A', level: 1 })).toBeNull();
  });
});
