import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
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

const { Accounts, RedirectToAccounts, RedirectToOperations } = await import('./Accounts');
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
  // A gain of 2 000 on 6 000 invested, and a loss of 500 on 2 500: two rows whose
  // percentages are far apart and whose weights are further, which is what tells a
  // weighted total from an average of the two.
  account({ gainAbs: '2000.00', gainPct: 33.33 }),
  account({
    id: 'acc-2',
    name: 'Linxea AV',
    type: 'av',
    valueEur: '2000.00',
    gainAbs: '-500.00',
    gainPct: -20,
  }),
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
  change: {
    startValue: '-26000',
    endValue: '-25000',
    contributions: '0',
    abs: '1000',
    invested: '-26000',
    pct: 3.8,
  },
  changeGross: {
    startValue: '14000',
    endValue: '15000',
    contributions: '0',
    abs: '1000',
    invested: '14000',
    pct: 7.1,
  },
};

/** Two operations and the count they were cut from, as GET /transactions answers. */
const OPERATIONS = {
  total: 2,
  rows: [
    {
      id: 'tx-1',
      date: '2026-08-26',
      label: 'Cinéma',
      amount: '-28.00',
      accountId: 'acc-1',
      accountName: 'PEA Boursobank',
      categoryId: null,
      note: null,
      fee: null,
      tax: null,
    },
    {
      id: 'tx-2',
      date: '2026-08-25',
      label: 'Salaire',
      amount: '2400.00',
      accountId: 'acc-3',
      accountName: 'Livret A',
      categoryId: 'cat-1',
      note: null,
      fee: null,
      tax: null,
    },
  ],
};

/** The category tree the row dropdown and the filter bar are both filled from. */
const CATEGORIES = [{ id: 'cat-1', name: 'Revenus', parentId: null }];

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

/** One month of movements on the PEA: a dated order, which is what an investment account moves. */
const MOVEMENTS = {
  total: 1,
  months: [
    {
      month: '2026-08',
      cashNet: null,
      invested: '250.00',
      earned: null,
      movements: [
        {
          kind: 'lot',
          id: 'lot-1',
          date: '2026-08-01',
          label: 'iShares Core MSCI World',
          amount: '250.00',
          accountId: 'acc-1',
          accountName: 'PEA Boursobank',
          side: 'buy',
          quantity: '2.5',
          unitPrice: '100.00',
          fee: null,
          holdingId: 'pos-1',
          perfSince: 8.4,
        },
      ],
    },
  ],
};

/** One dated balance, which is the whole of what a livret carries. */
const BALANCES = [{ id: 'bal-1', date: '2026-07-31', balance: '5000.00', currency: 'EUR' }];

/**
 * Where the router settled, which is not always where it was sent: this screen
 * redirects a tab slug it does not answer, and now also the long form of the tab that
 * writes no segment. Read by the assertions about the address itself.
 */
let landedOn = '';

function LocationProbe() {
  landedOn = useLocation().pathname;
  return null;
}

function renderAt(path: string) {
  landedOn = '';
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <LocationProbe />
        <Routes>
          <Route path="/comptes" element={<Accounts />} />
          <Route path="/comptes/:category" element={<Accounts />} />
          <Route path="/comptes/:category/:tab" element={<Accounts />} />
          <Route path="/comptes/:category/compte/:accountId" element={<Accounts />} />
          <Route path="/comptes/:category/compte/:accountId/:tab" element={<Accounts />} />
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

/**
 * The section rail this screen is framed in, by the name it announces itself under.
 *
 * It carries tabs and a panel of its own, which is why the two helpers under it exist:
 * a test about the view's tab bar must not be answerable by the rail's list of
 * categories, and the assertions below say which of the two levels they mean.
 */
function rail() {
  return screen.getByRole('tablist', { name: /catégories/i });
}

/** The view's own bar: the tablist that is not the rail. */
function detailTabs() {
  const bar = screen.getAllByRole('tablist').find((el) => el !== rail());
  return within(bar!).getAllByRole('tab');
}

/** The view's own panel, which the rail's wraps: the inner of the two. */
function detailPanel() {
  return screen.getAllByRole('tabpanel').at(-1)!;
}

/**
 * One card of the first tab, found by the heading it leads with.
 *
 * The first tab is four blocks now rather than one, so an assertion about any of them
 * has to say which: read against the whole panel, "the list items" are the ring's legend
 * as much as the sector bars, and "there is no chart here" is answered by the
 * performance curve two rows up. Every one of these cards is a `Card` leading with its
 * own `h2`, so the heading's parent is the card.
 */
function cardOf(heading: string | RegExp) {
  return screen.getByRole('heading', { name: heading }).parentElement!;
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * One category, opened on its Performance tab: the same dashboard payload one scope down,
 * carrying a contribution so the sentence that names an exclusion has something to name.
 */
const CATEGORY_DASHBOARD = {
  ...DASHBOARD,
  category: 'investissement',
  series: [
    { date: '2026-06-30', net: '7000.00', gross: '7000.00', incomplete: false },
    { date: '2026-07-31', net: '8000.00', gross: '8000.00', incomplete: false },
  ],
  change: {
    startValue: '7000',
    endValue: '8000',
    contributions: '500',
    abs: '500',
    invested: '7300',
    pct: 6.85,
  },
};

/** What the performance route answers for acc-1, a PEA whose lots date every euro in. */
const ACCOUNT_PERF = {
  flowsKnown: true,
  series: [
    { date: '2026-06-30', value: '7000.00', incomplete: false },
    { date: '2026-07-31', value: '8000.00', incomplete: false },
  ],
  change: {
    startValue: '7000',
    endValue: '8000',
    contributions: '500',
    abs: '500',
    invested: '7300',
    pct: 6.85,
  },
  seriesGap: null,
  seriesAssumption: null,
};

/**
 * And for acc-3, a livret, whose value is a balance somebody typed.
 * Two points, so there is a curve to draw, and no flow on file, so there is no return to
 * state over it. The server says which of the two it is; the tab must not guess.
 */
const STATED_PERF = {
  ...ACCOUNT_PERF,
  flowsKnown: false,
  change: {
    startValue: '5000',
    endValue: '5500',
    contributions: '0',
    abs: '500',
    invested: '5000',
    pct: 10,
  },
};

/**
 * What the Analyse tab reads for the investment category: a rate under the threshold,
 * a sector split covering three quarters of the value, and the projection that goes
 * with them. Enough sectors for the fourth onwards to be folded into one line.
 */
const ANALYSIS = {
  heldLines: 2,
  investedLines: 2,
  investedValue: 10000,
  ratedValue: 8000,
  avgTer: 0.25,
  projected: { years: 20, ter: 0.25, amount: 500 },
  costCurve: Array.from({ length: 21 }, (_, year) => ({ year, cost: year * 25 })),
  sectors: [
    { key: 'technology', pct: 31 },
    { key: 'financial_services', pct: 16 },
    { key: 'industrials', pct: 11 },
    { key: 'healthcare', pct: 22 },
    { key: 'energy', pct: 20 },
  ],
  sectorCoverageValue: 7500,
  sectorCoverage: 75,
  sectorsAsOf: '2026-08-01T00:00:00.000Z',
};

/** A category of passbooks: no line at all, so the tab has nothing it could say. */
const ANALYSIS_NO_LINES = {
  ...ANALYSIS,
  heldLines: 0,
  investedLines: 0,
  investedValue: 0,
  ratedValue: 0,
  avgTer: null,
  projected: { years: 20, ter: 0.2, amount: 0 },
  sectors: [],
  sectorCoverageValue: 0,
  sectorCoverage: 0,
  sectorsAsOf: null,
};

/**
 * What the variations route answers over the whole set: one move per account, and the
 * flag that decides whether a ratio may be drawn beside it at all. The livret carries a
 * real euro move and no return, which is the case the column has to draw as half a cell.
 */
const VARIATIONS = {
  window: 'ytd',
  accounts: [
    {
      accountId: 'acc-1',
      flowsKnown: true,
      change: {
        startValue: '7000',
        endValue: '8000',
        contributions: '500',
        abs: '500',
        invested: '7300',
        pct: 6.85,
      },
    },
    {
      accountId: 'acc-3',
      flowsKnown: false,
      change: {
        startValue: '4800',
        endValue: '5000',
        contributions: '0',
        abs: '200',
        invested: '4800',
        pct: 4.17,
      },
    },
  ],
};

/** The answers this screen can ask for, told apart by their path. */
function answer(path: string) {
  if (path === '/positions') return POSITIONS;
  // The ledger of operations, at /comptes/operations: one page of rows and the size of the
  // set it came from, plus the tree its row dropdown is filled from.
  if (path.startsWith('/transactions')) return OPERATIONS;
  if (path.startsWith('/categories')) return CATEGORIES;
  if (path.startsWith('/accounts/variations')) return VARIATIONS;
  if (path.startsWith('/movements')) return MOVEMENTS;
  if (path.endsWith('/balances')) return BALANCES;
  if (path.startsWith('/analysis')) {
    // acc-2 est l assurance vie: elle tient des lignes par nature et n en tient aucune
    // pour l instant, ce qui est le seul cas ou l onglet Analyse s ouvre sur une phrase.
    return path.includes('livret') || path.includes('acc-2') || path.includes('acc-3')
      ? ANALYSIS_NO_LINES
      : ANALYSIS;
  }
  if (path.includes('/performance')) return path.includes('acc-3') ? STATED_PERF : ACCOUNT_PERF;
  if (path.startsWith('/accounts')) return ACCOUNTS;
  // The whole wealth at the top of the page, or one category on its Performance tab.
  if (path.startsWith('/dashboard') && !path.includes('category=all')) return CATEGORY_DASHBOARD;
  return DASHBOARD;
}

describe('La page Comptes', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('montre le graphe patrimoine et ses periodes au-dessus des categories', async () => {
    renderAt('/comptes');
    await settle();

    // The shared card, and not a second drawing of the same figures: the gross/net
    // switch and the seven windows are what identify it.
    expect(screen.getByRole('button', { name: /Patrimoine net/ })).toBeTruthy();
    for (const label of ['24h', '7J', '1M', '3M', 'YTD', '1A', 'Tout']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
  });

  it('range les categories d actifs sous Actifs, et la dette en dehors', async () => {
    renderAt('/comptes');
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
    renderAt('/comptes');
    await settle();

    const card = screen.getByRole('link', { name: /Actions & Fonds/ });
    // 8 000 + 2 000, and the two accounts that make it up.
    expect(card.textContent).toContain('10\u202f000,00');
    expect(card.textContent).toContain('2 comptes');
    // Its share of the assets, which the debt is not part of: 10 000 / 15 000.
    expect(card.textContent).toMatch(/67\s%\sdes actifs/);
  });

  it('ouvre la categorie au clic et liste ses comptes avec leur montant', async () => {
    renderAt('/comptes');
    await settle();

    await click(screen.getByRole('link', { name: /Actions & Fonds/ }));

    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    const panel = detailPanel();
    expect(panel.textContent).toContain('PEA Boursobank');
    expect(panel.textContent).toContain('8\u202f000,00');
    expect(panel.textContent).toContain('Linxea AV');
    expect(panel.textContent).toContain('2\u202f000,00');
    // And nothing from another category.
    expect(panel.textContent).not.toContain('Livret A');
  });

  it('nomme son premier onglet pour ce qu il liste, qui sont des comptes', async () => {
    renderAt('/comptes/investissement');
    await settle();

    // "Comptes" et non "Actifs": a ce niveau l onglet liste les comptes de la categorie,
    // et c est un compte que le lecteur ouvre en cliquant une de ses rangees. Deux onglets
    // et non cinq: Performance, Analyse et Distribution sont des rangees du premier.
    expect(detailTabs().map((tab) => tab.textContent)).toEqual(['Comptes', 'Mouvements']);
    expect(screen.getByRole('tab', { name: 'Comptes' }).getAttribute('aria-selected')).toBe('true');
  });

  /**
   * Les trois rangees du premier onglet, dans l ordre du haut vers le bas.
   *
   * C est la forme entiere de l ecran et elle se lit ici plutot que sur une capture: la
   * bande (performance et repartition), la liste des comptes, puis ce que la categorie
   * coute et ce dont elle est faite. Une rangee posee ailleurs passerait toutes les
   * assertions de contenu de ce fichier sans que rien ne le dise.
   */
  it('empile les trois rangees du premier onglet dans l ordre annonce', async () => {
    renderAt('/comptes/investissement');
    await settle();

    const panel = detailPanel();
    const order = [
      'Performance',
      'Répartition par compte',
      'Frais courants',
      'Exposition sectorielle',
    ].map((name) => cardOf(name));
    for (const card of order) expect(panel.contains(card)).toBe(true);
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // Et la liste des comptes est entre la bande et l analyse, ce qui est le seul
    // endroit ou ce que le lecteur vient lire ligne a ligne a sa place. Un compte de la
    // liste plutot qu une ligne de tableau: la largeur que jsdom rapporte ici est sous
    // ce que six colonnes demandent, donc c est la liste d enregistrements qui est
    // dessinee, et c est un detail de ce fichier et non de l ecran.
    const account = screen.getByRole('link', { name: /PEA Boursobank/ });
    expect(
      cardOf('Répartition par compte').compareDocumentPosition(account) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      account.compareDocumentPosition(cardOf('Frais courants')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  /**
   * Une categorie dont aucun compte ne tient de lignes n a pas de rangee Analyse.
   *
   * Ce que cette rangee sait calculer, ce sont des frais courants et une exposition
   * sectorielle, deux proprietes de titres detenus. Un livret n en detient aucun, donc
   * la question n existe pas et la rangee non plus. La regle se lit sur les comptes et
   * jamais sur le nom de la categorie: le jour ou un livret tiendrait des lignes, la
   * rangee reviendrait sans que ce fichier bouge. Les onglets, eux, ne bougent plus: ils
   * sont deux quoi que la categorie tienne.
   */
  it('retire la rangee Analyse a une categorie qui ne tient aucun titre', async () => {
    renderAt('/comptes/livret');
    await settle();

    expect(detailTabs().map((tab) => tab.textContent)).toEqual(['Comptes', 'Mouvements']);
    expect(screen.queryByRole('heading', { name: 'Frais courants' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Exposition sectorielle' })).toBeNull();
    // Les deux autres rangees sont bien la, et la liste est remontee sous la bande.
    expect(screen.getByRole('heading', { name: 'Performance' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Répartition par compte' })).toBeTruthy();
  });

  /**
   * Chaque onglet dessine ou dit quelque chose, et aucun ne promet. Un troisieme onglet
   * ajoute a `detailTabs` atterrit ici sans rien derriere lui et echoue sur son nom.
   */
  it.each(['comptes', 'transactions'])(
    'repond sur l onglet %s de la categorie, sans rien promettre',
    async (slug) => {
      renderAt(`/comptes/investissement/${slug}`);
      await settle();

      const panel = detailPanel();
      expect(panel.textContent).not.toContain("n'est pas encore construit");
      // Something was drawn or something was said; an empty panel is the failure here.
      expect((panel.textContent ?? '').length).toBeGreaterThan(20);
    },
  );

  /**
   * The way out of a category, which is the rail and not a link above its heading.
   *
   * What such a link would promise is held here instead: the accounts home is reachable
   * from inside a category without the browser's own button. The rail is drawn at every
   * width -- a column from `xl` up and a row of chips below it -- so there is no size at
   * which this stops being the answer.
   */
  it('ramene a la liste des categories par le rail, sans bouton du navigateur', async () => {
    renderAt('/comptes/investissement');
    await settle();

    expect(screen.queryByRole('link', { name: 'Retour aux catégories' })).toBeNull();
    await click(screen.getByRole('tab', { name: "Vue d'ensemble" }));

    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Livrets/ })).toBeTruthy();
  });

  it('renvoie a la liste plutot que de rendre une categorie qui n existe pas', async () => {
    renderAt('/comptes/nimportequoi/actifs');
    await settle();

    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
  });

  /**
   * The add action left the sidebar for this page, so this is the only screen that
   * still carries it as its own primary control. What is held here is the pair a
   * label alone would not: that it is on the accounts home, and that it opens the
   * hub rather than one of its forms.
   */
  it('porte l action d ajout en tete de page, vers le hub', async () => {
    renderAt('/comptes');
    await settle();

    const cta = screen.getByRole('link', { name: 'Compléter votre patrimoine' });
    expect(cta.getAttribute('href')).toBe('/ajouter');
    // Beside the title rather than lost in the page: the same header block.
    const heading = screen.getByRole('heading', { name: 'Comptes', level: 1 });
    expect(heading.parentElement!.parentElement!.contains(cta)).toBe(true);
  });

  it('garde une seule facon d ajouter sur cet ecran', async () => {
    renderAt('/comptes');
    await settle();

    const toHub = screen
      .getAllByRole('link')
      .filter((a) => a.getAttribute('href')?.startsWith('/ajouter'));
    expect(toHub).toHaveLength(1);
  });
});

/**
 * The screen a brand-new account opens on, which is the one moment the way to add
 * something matters most: nothing else on the page competes with it, so the action
 * has to be there outright rather than behind the header of a page that never draws.
 *
 * The header CTA above lives in the branch this state returns before, so the two are
 * genuinely different controls and neither one covers for the other.
 */
describe('La page Comptes sur un compte tout neuf', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/accounts') ? [] : answer(path)),
    );
  });

  it('n affiche que ce qui manque, et le bouton qui le comble', async () => {
    renderAt('/comptes');
    await settle();

    expect(screen.getByText("Aucun compte pour l'instant")).toBeTruthy();
    const cta = screen.getByRole('link', { name: /Ajouter un compte ou une ligne/ });
    expect(cta.getAttribute('href')).toBe('/ajouter');
    // The one control on the page, so there is nothing to look past.
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});

/** The two accounts the last two blocks of this file open, as addresses. */
const PEA = '/comptes/investissement/compte/acc-1';
const LIVRET = '/comptes/livret/compte/acc-3';

/**
 * The level below: one account, on its own five tabs.
 *
 * What these hold the screen to is the shape rather than the drawing: that a compte is
 * an address and not a state, that its first tab lists what that one account holds and
 * nothing of its neighbours, that the way out leads up the path the reader came down,
 * and that a tab this account could never answer is neither drawn nor reachable.
 */
describe('Un compte de la page Comptes', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('ouvre le compte au clic sur sa ligne, a une adresse a lui', async () => {
    renderAt('/comptes/investissement');
    await settle();

    await click(screen.getByRole('link', { name: /PEA Boursobank/ }));

    // The account's own heading, and the category's demoted to the way back.
    expect(screen.getByRole('heading', { name: 'PEA Boursobank', level: 1 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Retour à Actions & Fonds' })).toBeTruthy();
  });

  it('liste dans son premier onglet les lignes de ce compte, et de lui seul', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('iShares Core MSCI World');
    expect(panel.textContent).toContain('42,5');
    expect(panel.textContent).toContain('7 996,00');
    // The other account's line, which /positions answers with and this tab must not show.
    expect(panel.textContent).not.toContain('Amundi CAC 40');
  });

  it('porte deux onglets quand il tient des lignes, le premier nomme Lignes', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    // Le meme onglet qu au-dessus, et un autre nom: une categorie liste des comptes, un
    // compte liste ses lignes. Un seul mot pour les deux listes en cachait une.
    //
    // "Lignes" et non "Actifs": sur cet ecran un actif est ce que le lecteur possede par
    // opposition a ce qu il doit -- c est le titre qui coiffe les categories sur
    // /comptes, en face de Passifs -- et "ligne" est deja le mot du produit pour un titre
    // detenu ("Vos lignes", "Ajouter une ligne", "Repartition par ligne").
    expect(detailTabs().map((tab) => tab.textContent)).toEqual(['Lignes', 'Mouvements']);
  });

  /**
   * Et les memes trois rangees qu une categorie, dans le meme ordre.
   *
   * C est tout l argument du composant partage: un lecteur qui descend d Actions & Fonds
   * a son PEA retrouve la performance au meme endroit, la repartition a cote et
   * l analyse en bas. Une fiche de compte rangee autrement serait une seconde forme a
   * apprendre pour la meme question posee un cran plus bas.
   */
  it('empile les memes trois rangees sur la fiche d un compte a titres', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    const order = [
      'Performance',
      'Répartition par ligne',
      'Frais courants',
      'Exposition sectorielle',
    ].map((name) => cardOf(name));
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // Et ce que le compte tient reste entre les deux, avec les gestes qui l accompagnent.
    expect(screen.getByRole('heading', { name: 'Gérer ce compte' })).toBeTruthy();
  });

  /** The same claim one level down, over the two tabs a PEA shows. */
  it.each(['actifs', 'transactions'])(
    'repond sur l onglet %s du compte, sans rien promettre',
    async (slug) => {
      renderAt(`${PEA}/${slug}`);
      await settle();

      const panel = detailPanel();
      expect(panel.textContent).not.toContain("n'est pas encore construit");
      expect((panel.textContent ?? '').length).toBeGreaterThan(20);
    },
  );

  it('ouvre les mouvements du compte sur son onglet Mouvements', async () => {
    renderAt(`${PEA}/transactions`);
    await settle();

    const panel = detailPanel();
    // The month as a heading, and the order under it: the shape the tab was asked for.
    expect(panel.querySelector('h2')!.textContent).toBe('Août 2026');
    expect(panel.textContent).toContain('iShares Core MSCI World');
    expect(panel.textContent).toContain('250,00');
    // An order is corrected where it is read: the row's control is a button opening the
    // five fields of its lot here, and no longer a link to another page.
    expect(screen.getByLabelText(/^Corriger l'ordre du .* sur iShares/).tagName).toBe('BUTTON');
    // The one link the tab draws is the way out to the ledger of operations, narrowed to
    // this account. Its own suite holds the address; here it is what says the row above is
    // not that link.
    expect([...panel.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/comptes/operations?compte=acc-1',
    ]);
  });

  it('ouvre le panneau de la ligne sur son nom, sans quitter le compte', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    // A control and not a link: the panel opens here, so nothing leads away.
    const open = screen.getByRole('button', { name: /^Ouvrir la ligne iShares/ });
    expect(open.getAttribute('href')).toBeNull();

    fireEvent.click(open);
    const dialog = screen.getByRole('dialog');
    // The security named, and the reading the panel exists for: what the line has been
    // worth. Nothing to type into, which is the whole of the panel now -- the orders are
    // a movement of the compte and the repair is a gesture on the row.
    expect(dialog.textContent).toContain('iShares Core MSCI World');
    expect(dialog.textContent).toContain('Valeur dans le temps');
    expect(screen.queryByLabelText('Quantité')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Supprimer la ligne' })).toBeNull();
  });

  it('corrige la ligne depuis le crayon de sa rangee, sans quitter le compte', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: /^Corriger la ligne iShares/ }));
    const dialog = screen.getByRole('dialog');
    // The line named, so the reader corrects a security and not a form, and the stored
    // values in the boxes rather than the rounded ones the row above shows.
    expect(dialog.textContent).toContain('iShares Core MSCI World');
    expect(screen.getByLabelText<HTMLInputElement>('Quantité').value).toBe('42.5');
    expect(screen.getByLabelText<HTMLInputElement>('Montant investi').value).toBe('6000');
    // Deleting the line is offered from here, and asks before it happens.
    expect(screen.getByRole('button', { name: 'Supprimer la ligne' })).toBeTruthy();
  });

  it('offre d ajouter une ligne a ce compte, avec ce compte deja choisi', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    const add = screen.getByRole('link', { name: 'Ajouter une ligne' });
    expect(add.getAttribute('href')).toBe('/ajouter/titres?account=acc-1');
  });

  it('appelle Details le premier onglet d un compte au solde saisi, et cache deux rangees', async () => {
    renderAt(`${LIVRET}/details`);
    await settle();

    // "Lignes" ne decrirait rien ici: ce compte ne contient aucune ligne, sa valeur est
    // un solde saisi a la main, et ce que l onglet peut porter ce sont ses propres
    // informations. Une repartition diviserait ce solde par lui-meme et l analyse lirait
    // des secteurs de titres absents: ni l une ni l autre n aura jamais de reponse ici,
    // donc ni l une ni l autre n est dessinee. Reste la performance, qui en a une -- la
    // variation de la valeur, sans pourcentage -- et ce que le compte est.
    expect(detailTabs().map((tab) => tab.textContent)).toEqual(['Détails', 'Mouvements']);
    expect(screen.queryByRole('heading', { name: 'Répartition par ligne' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Frais courants' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Exposition sectorielle' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Performance' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Fiche du compte' })).toBeTruthy();
  });

  it('montre le solde d un compte qui en porte un, et la façon d en saisir un autre', async () => {
    renderAt(`${LIVRET}/details`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('Solde de ce compte');
    // The dated balance the account carries, correctable where it is listed.
    expect(panel.textContent).toContain('5 000,00');
    expect(screen.getByRole('button', { name: 'Saisir un solde' })).toBeTruthy();
  });

  /**
   * The card that acts on the account rather than on what it holds, on both shapes of
   * the first tab: a compte whose value is a stated balance and one made of lines. What
   * each gesture does is asserted in `AccountActions.test.tsx`; what is asserted here is
   * that a reader who opens an account can reach them at all.
   */
  it('porte les gestes du compte sur les deux formes du premier onglet', async () => {
    renderAt(`${LIVRET}/details`);
    await settle();
    expect(screen.getByRole('heading', { name: 'Gérer ce compte' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Archiver' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeTruthy();

    cleanup();
    renderAt(`${PEA}/actifs`);
    await settle();
    expect(screen.getByRole('heading', { name: 'Gérer ce compte' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Archiver' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeTruthy();
  });

  it('ouvre le formulaire de saisie du solde au clic, pas avant', async () => {
    renderAt(`${LIVRET}/details`);
    await settle();

    expect(screen.queryByLabelText('Montant')).toBeNull();
    await click(screen.getByRole('button', { name: 'Saisir un solde' }));
    expect(screen.getByLabelText('Montant')).toBeTruthy();
    expect(screen.getByLabelText('Date')).toBeTruthy();
  });

  it('remonte du compte a sa categorie, puis de la aux categories', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    // The account keeps its own way back, which is the one step the rail beside it
    // does not name: to the category this account is filed in.
    await click(screen.getByRole('link', { name: 'Retour à Actions & Fonds' }));
    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();

    // And from there the rail, which is what the category's own removed link did.
    await click(screen.getByRole('tab', { name: "Vue d'ensemble" }));
    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
  });

  it('renvoie a la categorie un compte qui n est pas dans celle qu on demande', async () => {
    // acc-3 is the livret: asked for under Actions & Fonds it must not be drawn there.
    renderAt('/comptes/investissement/compte/acc-3/actifs');
    await settle();

    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Livret A', level: 1 })).toBeNull();
  });
});

/**
 * The Performance tab, at both levels, and what it refuses to say.
 *
 * The figure is Modified Dietz: the value's move less the money the reader moved, over
 * the capital that was really at work. What these hold is the part a screenshot cannot
 * prove — that the same component answers a category and an account, that the euros and
 * the ratio come from the one answer rather than from a subtraction done here, and above
 * all that the ratio is *absent* wherever the flows are not dated. A percentage shown
 * there would read as a return on a passbook whose rise is a transfer, which is the one
 * defect this tab was built to avoid.
 */
describe('L onglet Performance de la page Comptes', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('mesure une categorie dont les flux sont dates, ratio compris', async () => {
    renderAt('/comptes/investissement/performance');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('+500,00');
    expect(panel.textContent).toContain('6,85');
    expect(panel.textContent).toContain('de gain sur la période');
    // The deposits are out of both figures, and the sentence says so with the amount.
    expect(panel.textContent).toContain('Hors vos versements de 500');
    // And there is a curve, which is half of what the tab is for.
    expect(panel.querySelector('svg')).toBeTruthy();
  });

  it('retient le ratio sur une categorie de soldes saisis, et dit pourquoi', async () => {
    renderAt('/comptes/livret/performance');
    await settle();

    const panel = detailPanel();
    // The euro move of the value is a fact and stays; it is named as a variation.
    expect(panel.textContent).toContain('+500,00');
    expect(panel.textContent).toContain('de variation de la valeur sur la période');
    expect(panel.textContent).not.toContain('6,85');
    expect(panel.textContent).toContain("Aucun pourcentage n'est affiché ici");
    expect(panel.textContent).toContain('peut être un virement');
    // Nothing claims an exclusion that did not happen.
    expect(panel.textContent).not.toContain('Hors vos versements');
    expect(panel.querySelector('svg')).toBeTruthy();
  });

  it('mesure un compte de la meme façon, un niveau plus bas', async () => {
    renderAt(`${PEA}/performance`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('+500,00');
    expect(panel.textContent).toContain('6,85');
    expect(panel.textContent).toContain('Hors vos versements de 500');
    expect(get.mock.calls.map((c) => c[0])).toContain('/accounts/acc-1/performance?window=1y');
  });

  it('retient le ratio sur un compte dont le serveur dit que les flux manquent', async () => {
    renderAt(`${LIVRET}/performance`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('de variation de la valeur sur la période');
    expect(panel.textContent).toContain("Aucun pourcentage n'est affiché ici");
    expect(panel.textContent).not.toContain('10,00');
  });

  it('offre les sept periodes et redemande la mesure sur celle qu on choisit', async () => {
    renderAt(`${PEA}/performance`);
    await settle();

    // The seven the shared selector offers, "Tout" included: the same control as the bar
    // at the top of the screen, so a reader whose stored default is Tout finds it lit.
    const chips = screen.getByRole('group', { name: 'Période mesurée' });
    expect([...chips.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '24h',
      '7J',
      '1M',
      '3M',
      'YTD',
      '1A',
      'Tout',
    ]);
    expect(screen.getByRole('button', { name: '1A' }).getAttribute('aria-pressed')).toBe('true');

    await click(screen.getByRole('button', { name: '3M' }));
    expect(get.mock.calls.map((c) => c[0])).toContain('/accounts/acc-1/performance?window=3m');
  });
});

describe('L onglet Analyse de la page Comptes', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('dit sur quoi porte le taux, et le juge en mots autant qu en couleur', async () => {
    renderAt('/comptes/investissement/analyse');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('0,25 %');
    // The judgement is a word before it is a colour, and the sentence beside it names
    // what the percentage is an average of rather than leaving the reader to assume.
    expect(panel.textContent).toContain('Optimisé');
    expect(panel.textContent).toContain('par an sur les fonds et actions de cette catégorie');
    expect(panel.textContent).toContain('80,0 % de sa valeur investie');
  });

  it('projette le cout de ces frais, au taux et sur la duree qu il annonce', async () => {
    renderAt('/comptes/investissement/analyse');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('de frais sur 20 ans');
    // 10 000 € charged 0.25 % for twenty years, which is the last point of the curve.
    expect(panel.textContent).toContain('500,00');
    expect(panel.textContent).toContain('0,25 % par an');
  });

  it('nomme les trois premiers secteurs et replie le reste sous Autres', async () => {
    renderAt('/comptes/investissement/analyse');
    await settle();

    const shares = [...cardOf('Exposition sectorielle').querySelectorAll('li')].map(
      (li) => li.textContent,
    );
    // Largest first as the server sorted them, then one explicit line for the rest, so
    // the four still add up to the whole of what was analysed: 31 + 16 + 11 + 42.
    expect(shares).toEqual([
      'Technologie31,0 %',
      'Finance16,0 %',
      'Industrie11,0 %',
      'Autres42,0 %',
    ]);
  });

  it('dit quelle part de la valeur investie ces secteurs couvrent', async () => {
    renderAt('/comptes/investissement/analyse');
    await settle();

    // The shares add up to 100 % of three quarters of the category, and the reader is
    // told which three quarters rather than left to read 31 % as 31 % of everything.
    expect(detailPanel().textContent).toContain(
      'Ces parts portent sur 75,0 % de la valeur investie de cette catégorie',
    );
  });

  /**
   * L exposition geographique n a jamais eu de source dans ce produit, et elle avait une
   * carte pleine hauteur pour le dire -- soixante et un mots, sur la categorie et sur
   * chacun de ses comptes a titres, quatre ecrans de la demonstration. Elle finissait sur
   * « Cet onglet attend une source », a propos d une barre d onglets qui n en a plus que
   * deux depuis le 19 aout. La regle du fichier tranche: un bloc dessine sur rien promet
   * une reponse et rend une excuse.
   */
  it('ne dessine plus de carte pour l exposition geographique', async () => {
    renderAt('/comptes/investissement/analyse');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).not.toContain('Exposition géographique');
    expect(panel.textContent).not.toContain('attend une source');
    // Ce qui reste est ce qui a une reponse: le cout et la composition.
    expect(panel.textContent).toContain('Frais courants');
    expect(panel.textContent).toContain('Exposition sectorielle');
  });

  /**
   * Un compte qui tiendra des titres mais n en tient encore aucun garde son onglet et
   * l ouvre sur une phrase: la question a un sens ici, elle n a simplement pas encore
   * de reponse. C est ce qui la distingue d une categorie de livrets, qui n a pas
   * d onglet Analyse du tout parce que la question ne s y posera jamais.
   */
  it('dit en une phrase qu un compte a titres sans ligne n a rien a analyser', async () => {
    renderAt('/comptes/investissement/compte/acc-2/actifs');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('ne détient aucune ligne');
    // Not three cards of zeros: no bar and no threshold to judge against. The sentence
    // is the whole of the row, so the row holds no chart either -- asserted on the row
    // and not on the panel, the performance curve two rows above being a chart of its
    // own and a legitimate one.
    const said = screen.getByText(/ne détient aucune ligne/).parentElement!;
    expect(said.querySelector('svg')).toBeNull();
    expect(panel.textContent).not.toContain('Exposition sectorielle');
  });

  it('lit l analyse d un compte a son adresse, pas celle de sa categorie', async () => {
    renderAt(`${PEA}/analyse`);
    await settle();

    expect(get.mock.calls.map((c) => c[0])).toContain('/analysis/account/acc-1');
    expect(detailPanel().textContent).toContain('par an sur les fonds et actions de ce compte');
  });
});

/**
 * The first tab of either level, which is the table of assets.
 *
 * The claims here are the ones a screenshot cannot make: that a percentage on a total is
 * weighted rather than averaged, that a figure nobody may state is withheld while the
 * euros beside it are not, that a column nothing can fill is absent rather than empty,
 * and that the grouping, the search and the filter act on the rows and on the totals at
 * once. Each of those is a way for a table of money to lie quietly.
 */
describe('Le premier onglet, en tableau', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  // The switch, the folds, the filter and the sort are remembered per reader, so a test
  // that flipped one of them would hand it to the next test.
  //
  // And the box is widened past what the table asks for. jsdom lays nothing out, so the
  // width every element reports is the stub at the top of this file, 640px, which is
  // under the 720px six columns need: left alone, every assertion below would be made
  // against the record list rather than the table, and the table would be covered by
  // nothing. The last test in this file is the one that asserts the other side.
  beforeEach(() => {
    localStorage.clear();
    Element.prototype.getBoundingClientRect = () =>
      ({
        width: 1200,
        height: 288,
        top: 0,
        left: 0,
        right: 1200,
        bottom: 288,
        x: 0,
        y: 0,
      }) as DOMRect;
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = () =>
      ({
        width: 640,
        height: 288,
        top: 0,
        left: 0,
        right: 640,
        bottom: 288,
        x: 0,
        y: 0,
      }) as DOMRect;
  });

  it('porte les quatre colonnes de la reference, et le total en tete', async () => {
    renderAt('/comptes/investissement');
    await settle();

    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).toEqual(['Nom', 'Type', 'Répartition', 'Valeur', 'Plus-value', 'Var. YTD']);

    // The total leads the rows rather than closing them, and says how many it answers
    // for -- in the word for what they are. These rows are accounts, so it counts
    // comptes; it used to say "2 actifs" whatever it was over.
    const rows = screen.getAllByRole('row');
    expect(rows[1]!.textContent).toContain('Total');
    expect(rows[1]!.textContent).toContain('2 comptes');
    expect(rows[1]!.textContent).toContain('10\u202f000,00');
  });

  /**
   * Le mot "actif" ne nomme qu une chose sur cet ecran: ce que le lecteur possede par
   * opposition a ce qu il doit -- le titre qui coiffe les categories sur /comptes, en
   * face de Passifs, et la phrase qui les separe ("Une dette n'est pas un actif").
   *
   * La ligne de total du meme tableau disait "3 actifs" au-dessus de trois comptes,
   * "1 actif" au-dessus d une ligne, et "2 actifs" au-dessus de deux dettes -- soit
   * exactement le contraire de cette phrase, sur le meme ecran. Elle compte desormais ce
   * qu elle a sous elle, et le mot vient du perimetre (`ListedThing`, dans
   * `categories.ts`, a cote des noms d onglets qui se decident au meme endroit).
   */
  it.each([
    ['/comptes/investissement', '2 comptes'],
    ['/comptes/passif', '1 compte'],
    [`${PEA}/actifs`, '1 ligne'],
  ])('compte ce que %s liste, et jamais des actifs', async (route, said) => {
    renderAt(route);
    await settle();

    const total = screen.getAllByRole('row')[1]!;
    expect(total.textContent).toContain('Total');
    expect(total.textContent).toContain(said);
    expect(total.textContent).not.toMatch(/actifs?/);
  });

  it('pondere le pourcentage d un total au lieu d en faire une moyenne', async () => {
    renderAt('/comptes/investissement');
    await settle();

    // +2 000 on 6 000 and -500 on 2 500: 1 500 over 8 500 is 17,65 %. The average of the
    // two rows would read 6,67 %, which is a figure no capital ever earned.
    const total = screen.getAllByRole('row')[1]!;
    expect(total.textContent).toContain('+1\u202f500,00');
    expect(total.textContent).toContain('+17,65');
    expect(total.textContent).not.toContain('6,67');
  });

  it('donne la variation en euros du livret et lui refuse le pourcentage', async () => {
    renderAt('/comptes/livret');
    await settle();

    // The euros are the move of a value and are true; the ratio would be a return, and
    // this account records neither a deposit nor a month of interest.
    const row = screen.getAllByRole('row').find((it) => it.textContent?.includes('Livret A'))!;
    expect(row.textContent).toContain('+200,00');
    expect(row.textContent).not.toContain('4,17');
  });

  it('ne dessine pas une colonne que rien dans ce perimetre ne remplit', async () => {
    renderAt('/comptes/livret');
    await settle();

    // No cost is on file for a passbook, so there is no gain: a column of dashes across
    // it would read as savings that earned nothing.
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).not.toContain('Plus-value');
    expect(headers).toContain('Var. YTD');
  });

  /**
   * La bascule "Grouper par type" se lit sur les lignes affichees.
   *
   * Grouper par type une categorie qui n en porte qu un donne un seul entete au-dessus
   * de toute la liste: un controle qui ne peut rien apprendre. Il disparait donc, et il
   * revient de lui-meme le jour ou la categorie gagne un second type, sans qu une liste
   * de categories meritantes soit tenue a jour quelque part.
   */
  it('n offre pas de grouper par type une categorie qui n en porte qu un', async () => {
    renderAt('/comptes/livret');
    await settle();

    expect(screen.queryByRole('switch', { name: 'Grouper par type' })).toBeNull();
    // Et la liste est bien la: c est le controle qui manque, pas son tableau.
    expect(screen.getAllByRole('row').some((it) => it.textContent?.includes('Livret A'))).toBe(
      true,
    );
  });

  it('offre de grouper par type des que deux types sont affiches', async () => {
    renderAt('/comptes/investissement');
    await settle();

    // Un PEA et une assurance vie: la question "par type" a deux reponses, donc elle
    // vaut d etre posee.
    expect(screen.getByRole('switch', { name: 'Grouper par type' })).toBeTruthy();
  });

  it('groupe par type a la bascule, chaque entete portant ses propres totaux', async () => {
    renderAt('/comptes/investissement');
    await settle();

    await click(screen.getByRole('switch', { name: 'Grouper par type' }));

    // The type column goes: the header above the rows names it.
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).not.toContain('Type');
    const pea = screen.getByRole('button', { name: /^Plier ou déplier PEA$/ });
    const row = pea.closest('tr')!;
    expect(row.textContent).toContain('1 compte');
    expect(row.textContent).toContain('8\u202f000,00');
    expect(row.textContent).toContain('+2\u202f000,00');
  });

  it('plie un groupe sans lui faire perdre ses figures', async () => {
    renderAt('/comptes/investissement');
    await settle();
    await click(screen.getByRole('switch', { name: 'Grouper par type' }));

    const fold = screen.getByRole('button', { name: /^Plier ou déplier PEA$/ });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    await click(fold);

    // The account is gone, the group's own figures are not: a fold that took its total
    // with it is a fold nobody would use twice.
    expect(screen.queryByRole('link', { name: /PEA Boursobank/ })).toBeNull();
    expect(fold.closest('tr')!.textContent).toContain('8\u202f000,00');
  });

  it('cherche sur ce que la ligne dit, accents et casse compris', async () => {
    renderAt('/comptes/investissement');
    await settle();

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'LINXEA' } });
    });
    await settle();

    expect(screen.queryByRole('link', { name: /PEA Boursobank/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Linxea AV/ })).toBeTruthy();
    // And the total follows the rows: a heading answering for rows nobody can see is a
    // table of money lying quietly.
    expect(screen.getAllByRole('row')[1]!.textContent).toContain('1 compte');
    expect(screen.getAllByRole('row')[1]!.textContent).toContain('2\u202f000,00');
  });

  it('offre en filtre les types reellement presents, et narrows sur celui choisi', async () => {
    renderAt('/comptes/investissement');
    await settle();

    await click(screen.getByRole('button', { name: 'Filtrer par Type' }));
    const choices = screen.getAllByRole('checkbox');
    expect(choices.length).toBe(2);

    await click(choices[0]!);
    // One type kept, and the chip says so rather than going back to reading "+ Type".
    expect(screen.getByRole('button', { name: 'Filtrer par Type' }).textContent).toBe('Type : 1');
    expect(screen.getAllByRole('row').length).toBe(3);
  });

  it('mene le nom du compte a son propre onglet Lignes', async () => {
    renderAt('/comptes/investissement');
    await settle();

    expect(screen.getByRole('link', { name: /PEA Boursobank/ }).getAttribute('href')).toBe(
      '/comptes/investissement/compte/acc-1/actifs',
    );
  });

  it('cesse d etre un tableau quand sa carte est trop etroite pour ses colonnes', async () => {
    // 500px of card against the 720px six columns ask for. What replaces the table is a
    // list of records and not a table restyled: the amount stays whole, which is the one
    // rule the whole shape exists for.
    Element.prototype.getBoundingClientRect = () =>
      ({
        width: 500,
        height: 288,
        top: 0,
        left: 0,
        right: 500,
        bottom: 288,
        x: 0,
        y: 0,
      }) as DOMRect;
    renderAt('/comptes/investissement');
    await settle();

    expect(screen.queryByRole('table')).toBeNull();
    const list = screen.getByRole('list', { name: 'Comptes' });
    expect(list.textContent).toContain('PEA Boursobank');
    expect(list.textContent).toContain('8\u202f000,00');
    // Each figure still under the name of the column it came from, written out because a
    // record carries two moves of the same shape.
    expect(list.textContent).toContain('Plus-value');
    expect(list.textContent).toContain('Var. YTD');
  });

  it('dit la quantite detenue sous le nom de la ligne, et non dans une colonne', async () => {
    renderAt(`${PEA}/actifs`);
    await settle();

    const row = screen
      .getAllByRole('row')
      .find((it) => it.textContent?.includes('iShares Core MSCI World'))!;
    expect(row.textContent).toContain('IWDA.AS');
    expect(row.textContent).toContain('42,5');
    // No YTD at this level: a line has no curve of its own to measure a year against.
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).not.toContain(
      'Var. YTD',
    );
  });
});

/* -------------------------------------------------------------------------- */

/**
 * L adresse d une categorie, qui ne porte plus deux fois le meme mot.
 *
 * `/comptes/investissement/comptes` disait "comptes" a la categorie et "comptes" a son
 * premier onglet. L onglet par defaut n ecrit plus son segment, donc la categorie seule
 * est cet ecran. Trois choses sont tenues ici, et la premiere n est pas negociable:
 * l ancienne forme longue reste une adresse valide et mene au meme ecran; le saut de
 * l une a l autre ne coute aucune entree d historique; et une seule des deux est jamais
 * ecrite, sinon deux adresses designent un ecran et le lecteur ne sait plus laquelle
 * partager.
 */
describe('L adresse d une categorie', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('montre le premier onglet sans que l adresse le nomme', async () => {
    renderAt('/comptes/investissement');
    await settle();

    expect(landedOn).toBe('/comptes/investissement');
    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Comptes' }).getAttribute('aria-selected')).toBe('true');
  });

  it('ramene l ancienne forme longue sur la courte, sur le meme ecran', async () => {
    renderAt('/comptes/investissement/comptes');
    await settle();

    expect(landedOn).toBe('/comptes/investissement');
    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    expect(detailPanel().textContent).toContain('PEA Boursobank');
  });

  /**
   * Une seule forme est ecrite: le rail, la carte de la categorie et l onglet lui-meme
   * pointent tous la forme courte, et l autre onglet pend dessous.
   */
  it('n ecrit que la forme courte, partout ou elle est ecrite', async () => {
    renderAt('/comptes');
    await settle();

    expect(within(rail()).getByRole('tab', { name: 'Actions & Fonds' }).getAttribute('href')).toBe(
      '/comptes/investissement',
    );
    expect(screen.getByRole('link', { name: /Actions & Fonds/ }).getAttribute('href')).toBe(
      '/comptes/investissement',
    );

    cleanup();
    renderAt('/comptes/investissement');
    await settle();

    expect(detailTabs().map((tab) => tab.getAttribute('href'))).toEqual([
      '/comptes/investissement',
      '/comptes/investissement/transactions',
    ]);
  });

  /**
   * L adresse du premier onglet est le prefixe de celle de l autre, donc sans `end` la
   * barre allumerait deux onglets a la fois depuis Mouvements.
   */
  it('n allume qu un onglet, y compris depuis l onglet qui pend sous le premier', async () => {
    renderAt('/comptes/investissement/transactions');
    await settle();

    const lit = detailTabs().filter((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(lit.map((tab) => tab.textContent)).toEqual(['Mouvements']);
  });

  it('ramene sur la forme courte un onglet que la categorie ne connait pas', async () => {
    renderAt('/comptes/livret/nimportequoi');
    await settle();

    expect(landedOn).toBe('/comptes/livret');
  });

  /**
   * Les trois adresses retirees le 2026-08-19, qui menent a l ecran qui a repris leur
   * contenu.
   *
   * Performance, Analyse et Distribution ont ete des onglets a elles pendant assez
   * longtemps pour etre dans des favoris et dans des liens envoyes. Chacune est
   * aujourd hui une rangee du premier onglet, donc chacune doit y mener plutot que de
   * tomber en erreur ou de rebondir sur la liste des categories. Rien n a ete ajoute pour
   * cela: c est la meme branche qui renvoie un slug inconnu, et ce test est ce qui dit
   * qu elle couvre bien ces trois-la.
   */
  it.each(['performance', 'analyse', 'distribution'])(
    'mene au premier onglet l ancienne adresse /%s d une categorie',
    async (slug) => {
      renderAt(`/comptes/investissement/${slug}`);
      await settle();

      expect(landedOn).toBe('/comptes/investissement');
      expect(screen.getByRole('tab', { name: 'Comptes' }).getAttribute('aria-selected')).toBe(
        'true',
      );
      // Et ce que l adresse promettait est bien sur cet ecran-la.
      expect(screen.getByRole('heading', { name: 'Performance' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Répartition par compte' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Frais courants' })).toBeTruthy();
    },
  );

  /** La meme chose un niveau plus bas, ou c est une autre branche qui redirige. */
  it.each(['performance', 'analyse', 'distribution'])(
    'mene au premier onglet l ancienne adresse /%s d un compte',
    async (slug) => {
      renderAt(`${PEA}/${slug}`);
      await settle();

      expect(landedOn).toBe(`${PEA}/actifs`);
      expect(screen.getByRole('tab', { name: 'Lignes' }).getAttribute('aria-selected')).toBe(
        'true',
      );
      expect(screen.getByRole('heading', { name: 'Répartition par ligne' })).toBeTruthy();
    },
  );
});

/* -------------------------------------------------------------------------- */

/**
 * The older address this screen still answers, by redirect.
 *
 * Nothing renders here: what is asserted is where the reader lands, which is the
 * whole point of the redirect. A category, a tab, an account and an account's tab
 * can each sit under that address, so each of them is walked rather than the root
 * alone -- a redirect dropping the tail would send every one of those bookmarks
 * to the top of the list and look, from the outside, like it worked.
 */
describe('L ancienne adresse /comptes-v2', () => {
  let landed = '';

  function Landed() {
    const { pathname, search, hash } = useLocation();
    landed = `${pathname}${search}${hash}`;
    return null;
  }

  function follow(from: string) {
    landed = '';
    render(
      <MemoryRouter initialEntries={[from]}>
        <Routes>
          <Route path="/comptes-v2/*" element={<RedirectToAccounts />} />
          <Route path="/comptes/*" element={<Landed />} />
        </Routes>
      </MemoryRouter>,
    );
    return landed;
  }

  it('mene a la nouvelle, avec toute la profondeur du lien', () => {
    expect(follow('/comptes-v2')).toBe('/comptes');
    expect(follow('/comptes-v2/investissement')).toBe('/comptes/investissement');
    expect(follow('/comptes-v2/investissement/analyse')).toBe('/comptes/investissement/analyse');
    expect(follow('/comptes-v2/livret/compte/acc-3')).toBe('/comptes/livret/compte/acc-3');
    expect(follow('/comptes-v2/livret/compte/acc-3/performance')).toBe(
      '/comptes/livret/compte/acc-3/performance',
    );
  });

  it('emporte la requete et le fragment', () => {
    expect(follow('/comptes-v2/investissement/actifs?tri=valeur#total')).toBe(
      '/comptes/investissement/actifs?tri=valeur#total',
    );
  });
});

/* -------------------------------------------------------------------------- */

/**
 * The ledger of every operation, at its entry of the rail.
 *
 * It was /transactions, a page of its own in the sidebar. What is asserted here is the
 * three things that move when a view changes address: the view itself is what the address
 * draws, the rail lights the entry that holds it and names the panel by it, and the old
 * address lands on the new one carrying the question in its query string -- which is where
 * that page keeps every filter, so a redirect dropping the tail would answer a different
 * question while looking, from the outside, like it worked.
 */
describe('L adresse /comptes/operations', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('dessine le registre des operations, et allume son entree du rail', async () => {
    renderAt('/comptes/operations');
    await settle();

    // The view: its own heading, its operations, and the search box the account's tab has
    // not got. The count says the page held everything the set holds.
    expect(screen.getByRole('heading', { name: 'Vos opérations', level: 1 })).toBeTruthy();
    expect(screen.getByLabelText('Rechercher une opération')).toBeTruthy();
    expect(detailPanel().textContent).toContain('Cinéma');
    expect(detailPanel().textContent).toContain('Salaire');

    const lit = within(rail())
      .getAllByRole('tab')
      .filter((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(lit.map((tab) => tab.textContent)).toEqual(['Vos opérations']);
    const panel = screen.getAllByRole('tabpanel')[0]!;
    expect(document.getElementById(panel.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Vos opérations',
    );
  });

  /* Unlike the lines beside it, this entry is drawn whatever the reader holds: the view has
     a first-run card of its own naming the gesture that fills it, so there is nothing to
     send back to the list. */
  it('reste dans le rail d un lecteur qui ne tient aucune ligne', async () => {
    renderAt('/comptes/livret');
    await settle();

    expect(
      within(rail())
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toContain('Vos opérations');
  });

  it('reprend l ancienne adresse, avec la question qu elle porte', () => {
    let landed = '';
    function Landed() {
      const { pathname, search, hash } = useLocation();
      landed = `${pathname}${search}${hash}`;
      return null;
    }
    const follow = (from: string) => {
      landed = '';
      render(
        <MemoryRouter initialEntries={[from]}>
          <Routes>
            <Route path="/transactions" element={<RedirectToOperations />} />
            <Route path="/comptes/*" element={<Landed />} />
          </Routes>
        </MemoryRouter>,
      );
      return landed;
    };

    expect(follow('/transactions')).toBe('/comptes/operations');
    // Six filters and a search live in that query string, and a bookmark is one question.
    expect(follow('/transactions?recherche=plombier&sens=sorties')).toBe(
      '/comptes/operations?recherche=plombier&sens=sorties',
    );
    expect(follow('/transactions?compte=acc-1#bas')).toBe('/comptes/operations?compte=acc-1#bas');
  });
});

/* -------------------------------------------------------------------------- */

/**
 * The age of a balance somebody typed, where the reader meets the account.
 *
 * Two voices that must not be mistaken for one another: the quote mark is a date in
 * brackets and only appears when a quote is overdue, this one is an age in words and
 * appears whenever a person typed the figure. The age itself is asserted in
 * `ValueAge.test.tsx`; what is asserted here is that the list of a category carries it,
 * and carries it on the accounts whose value was typed rather than quoted.
 */
describe('La liste des comptes d une categorie', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => {
      if (path === '/accounts') {
        return Promise.resolve(
          ACCOUNTS.map((a) => (a.id === 'acc-3' ? { ...a, balanceAsOf: '2021-04-18' } : a)),
        );
      }
      return Promise.resolve(answer(path));
    });
  });

  it('vieillit un solde saisi a la main a cote de son montant', async () => {
    renderAt('/comptes/livret');
    await settle();

    const spoken = screen.getByText(/Valeur saisie le/);
    expect(spoken.textContent).toContain('2021');
  });

  it('ne dit rien sur un compte titres, dont la fraicheur est celle des cours', async () => {
    renderAt('/comptes/investissement');
    await settle();

    expect(screen.queryByText(/Valeur saisie le/)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */

/**
 * Le rail qui encadre les cinq vues de /comptes.
 *
 * Ce qu il ajoute est un raccourci et rien d autre: aucune adresse nouvelle, et depuis
 * le fond d une fiche de compte, un clic pour arriver a une autre categorie. Les cas
 * ci-dessous tiennent les trois proprietes qui rendent ce raccourci utilisable: la
 * liste se deduit des comptes du lecteur, l entree allumee suit l adresse et non un
 * clic, et le clic mene bien la ou l entree l annonce.
 */
describe('Le rail de la page Comptes', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  /** Les entrees du rail, dans l ordre ou il les dessine. */
  function railTabs() {
    return within(rail()).getAllByRole('tab');
  }

  it('liste l accueil, les lignes, puis une entree par categorie, les dettes en dernier', async () => {
    renderAt('/comptes');
    await settle();

    // L accueil, les deux vues qui traversent les enveloppes -- la seconde toujours la, la
    // troisieme seulement parce que ce lecteur tient une ligne -- puis les actifs par poids
    // (10 000 puis 5 000) et la dette apres. Rien d autre: ce lecteur n a ni crypto ni
    // immobilier, et une categorie vide n a pas d entree.
    expect(railTabs().map((tab) => tab.textContent)).toEqual([
      "Vue d'ensemble",
      'Vos opérations',
      'Vos lignes',
      'Actions & Fonds',
      'Livrets',
      'Prêts / passifs',
    ]);
  });

  /**
   * Les dix destinations du rail sont de meme rang, et arrivent de meme rang.
   *
   * Deux ne le faisaient pas: « Vos opérations » et « Vos lignes » venaient des anciennes
   * pages /transactions et /positions et avaient garde leur titre de composant embarque,
   * un `h2` de 20 px la ou les cinq autres vues ouvrent sur un `h1` de 30. Rien d autre
   * sur ces deux adresses ne portait de `h1`: « aller au titre principal » n y trouvait
   * rien du tout, et a l oeil elles arrivaient plus petites, comme si l on etait descendu
   * d un cran sans l avoir demande.
   */
  it('ouvre chaque entree du rail sur un titre de page, et un seul', async () => {
    for (const path of [
      '/comptes',
      '/comptes/operations',
      '/comptes/lignes',
      '/comptes/investissement',
      '/comptes/livret',
      '/comptes/passif',
    ]) {
      const view = renderAt(path);
      await settle();
      const titles = screen.getAllByRole('heading', { level: 1 });
      expect(titles.map((h) => h.textContent)).toHaveLength(1);
      expect(titles[0]!.textContent).toBeTruthy();
      view.unmount();
    }
  });

  it('allume l entree que porte l adresse, jusqu au fond d une fiche de compte', async () => {
    renderAt('/comptes/investissement/compte/acc-1/performance');
    await settle();

    const selected = railTabs().filter((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(selected.map((tab) => tab.textContent)).toEqual(['Actions & Fonds']);
    // Et le panneau se nomme par elle, pour qui l ecoute plutot que de la voir.
    const panel = screen.getAllByRole('tabpanel')[0]!;
    expect(document.getElementById(panel.getAttribute('aria-labelledby')!)?.textContent).toBe(
      'Actions & Fonds',
    );
  });

  it('mene en un clic du fond d une fiche de compte a une autre categorie', async () => {
    renderAt('/comptes/investissement/compte/acc-1/distribution');
    await settle();

    await click(within(rail()).getByRole('tab', { name: 'Livrets' }));

    // Le premier onglet de la categorie visee, atteint sans repasser par l accueil.
    expect(screen.getByRole('heading', { name: 'Livrets', level: 1 })).toBeTruthy();
    expect(detailPanel().textContent).toContain('Livret A');
  });

  /**
   * L accueil garde son role: le rail s ajoute a la page, il ne la remplace pas. Son
   * entree est la seule dont l adresse est exactement /comptes, donc la seule qui ne
   * doit pas s allumer des qu une categorie est ouverte.
   */
  it('n allume l accueil que sur l accueil, et l accueil garde ses cartes', async () => {
    renderAt('/comptes');
    await settle();

    expect(railTabs()[0]!.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('link', { name: /Actions & Fonds/ })).toBeTruthy();

    cleanup();
    renderAt('/comptes/livret');
    await settle();

    expect(railTabs()[0]!.getAttribute('aria-selected')).toBe('false');
  });
});
