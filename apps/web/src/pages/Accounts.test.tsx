import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { Fragment } from 'react';
import { ACCOUNT_CATEGORIES } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';

installLocalStorage();

const { get } = await import('../test/doubles/api');

stubElementRect(640, 288);

const { Accounts } = await import('./Accounts');
const { GHOST_DELAY_MS } = await import('../components/ghost/GhostPage');
/** The sample answers the operations panel draws itself from while it waits. */
const { transactions: OPERATIONS_FIXTURE } = (
  await import('../components/ghost/fixtures/transactions.json')
).default;
const i18n = (await import('../i18n')).default;

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'PEA Banque du Toucan',
    type: 'pea',
    institution: 'Banque du Toucan',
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
    name: 'Sérénix AV',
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
      accountName: 'PEA Banque du Toucan',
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
      name: 'Mappemonde Actions',
      ticker: 'MAPM.ZZ',
      isin: 'ZZMAPMONDE17',
      kind: 'etf',
      accountId: 'acc-1',
      accountName: 'PEA Banque du Toucan',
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
      name: 'Mappemonde France',
      ticker: null,
      isin: null,
      kind: 'etf',
      accountId: 'acc-2',
      accountName: 'Sérénix AV',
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
          label: 'Mappemonde Actions',
          amount: '250.00',
          accountId: 'acc-1',
          accountName: 'PEA Banque du Toucan',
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
          {/* The shape of `App`'s own table: one set of routes per category, at the root. */}
          <Route path="/patrimoine" element={<Accounts />} />
          <Route path="/operations" element={<Accounts category="operations" />} />
          <Route path="/lignes" element={<Accounts category="lignes" />} />
          {ACCOUNT_CATEGORIES.map((key) => (
            <Fragment key={key}>
              <Route path={`/${key}`} element={<Accounts category={key} />} />
              <Route path={`/${key}/:tab`} element={<Accounts category={key} />} />
              <Route path={`/${key}/compte/:accountId`} element={<Accounts category={key} />} />
              <Route
                path={`/${key}/compte/:accountId/:tab`}
                element={<Accounts category={key} />}
              />
            </Fragment>
          ))}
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
 * The bar of the three readings that cross the envelopes, over the section's own home:
 * what the reader owns, every operation at once, every held line at once. It is the
 * first tablist on the page; a category or an account draws its own under it.
 */
function crossTabs() {
  return within(screen.getAllByRole('tablist')[0]!).getAllByRole('tab');
}

/** The view's own bar: the tablist a category or an account draws for its tabs. */
function detailTabs() {
  const bars = screen.getAllByRole('tablist');
  return within(bars.at(-1)!).getAllByRole('tab');
}

/** The view's own panel: the inner of the two. */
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
  // `closest` and not the parent: a card whose heading shares a row with a selector wraps
  // the two in a header block, and the parent of the heading is then that block rather
  // than the card. `.rounded-card` is what `Card` itself draws with.
  const heard = screen.getByRole('heading', { name: heading });
  return (heard.closest('.rounded-card') ?? heard.parentElement!) as HTMLElement;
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
  /* Ranked by weight, which is how the route hands them over (`analysis.service.ts`
     sorts on `pct` before answering). Five of them, close enough together that the two
     folded into the tail outweigh the largest named one: 22 against 37. That is the
     shape the fold has to survive, since the card ranks what it is given. */
  sectors: [
    { key: 'technology', pct: 22 },
    { key: 'financial_services', pct: 21 },
    { key: 'industrials', pct: 20 },
    { key: 'healthcare', pct: 19 },
    { key: 'energy', pct: 18 },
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
  // The ledger of operations, at /operations: one page of rows and the size of
  // the set it came from, plus the tree its row dropdown is filled from. The route is
  // `/transactions`; the tab that draws it is called Mouvements, and the two words are
  // deliberately not the same one.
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

describe('the wealth screen', () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('shows the wealth curve and its periods above the categories', async () => {
    renderAt('/patrimoine');
    await settle();

    // The shared card, and not a second drawing of the same figures: the gross/net
    // switch and the seven windows are what identify it.
    expect(screen.getByRole('button', { name: /Patrimoine net/ })).toBeTruthy();
    for (const label of ['24h', '7J', '1M', '3M', 'YTD', '1A', 'Tout']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
  });

  it('files the asset categories under Actifs, and the debt outside', async () => {
    renderAt('/patrimoine');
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

  /**
   * L ordre des cartes, et d ou il vient.
   *
   * Elles sortaient par leur poids, la plus grosse en tete: l ordre changeait donc le jour
   * ou une valeur changeait, et la barre laterale, qui lit la meme liste, changeait avec
   * lui. Elles sortent maintenant dans l ordre partage -- du plus courant au plus rare --
   * qui est le meme sur toutes les surfaces qui listent les categories. Le montant, lui,
   * est sur la carte.
   */
  it('orders the cards from the commonest to the rarest, and not by their weight', async () => {
    renderAt('/patrimoine');
    await settle();

    const assets = screen.getByRole('heading', { name: 'Actifs', level: 2 });
    const drawn = [...assets.parentElement!.querySelectorAll('a')].map(
      (a) => a.textContent?.split('\n')[0] ?? '',
    );
    // Les livrets pesent 5 000 contre 10 000 aux actions, et passent devant quand meme.
    expect(drawn.findIndex((c) => c.includes('Livrets'))).toBeLessThan(
      drawn.findIndex((c) => c.includes('Actions & Fonds')),
    );
  });

  it('says on the card, before any click, what the category weighs and how many it holds', async () => {
    renderAt('/patrimoine');
    await settle();

    const card = screen.getByRole('link', { name: /Actions & Fonds/ });
    // 8 000 + 2 000, and the two accounts that make it up.
    expect(card.textContent).toContain('10\u202f000,00');
    expect(card.textContent).toContain('2 comptes');
    // Its share of the assets, which the debt is not part of: 10 000 / 15 000.
    expect(card.textContent).toMatch(/67\s%\sdes actifs/);
  });

  it('opens the category on a click and lists its accounts with their amounts', async () => {
    renderAt('/patrimoine');
    await settle();

    await click(screen.getByRole('link', { name: /Actions & Fonds/ }));

    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    const panel = detailPanel();
    expect(panel.textContent).toContain('PEA Banque du Toucan');
    expect(panel.textContent).toContain('8\u202f000,00');
    expect(panel.textContent).toContain('Sérénix AV');
    expect(panel.textContent).toContain('2\u202f000,00');
    // And nothing from another category.
    expect(panel.textContent).not.toContain('Livret A');
  });

  it('names its first tab for what it lists, which is accounts', async () => {
    renderAt('/investissement');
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
  it('stacks the three rows of the first tab in the order it states', async () => {
    renderAt('/investissement');
    await settle();

    // Trois rangees et non quatre cartes: l exposition sectorielle est une vue de la
    // carte de repartition, derriere son selecteur, et la rangee du bas ne porte plus
    // que ce qui repond a une autre question -- ce que la detention coute.
    const panel = detailPanel();
    const order = ['Performance', 'Répartition par compte', 'Frais courants'].map((name) =>
      cardOf(name),
    );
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
    const account = screen.getByRole('link', { name: /PEA Banque du Toucan/ });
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
  it('takes the Analyse row away from a category that holds no security', async () => {
    renderAt('/livret');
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
  it.each(['comptes', 'mouvements'])(
    'repond sur l onglet %s de la categorie, sans rien promettre',
    async (slug) => {
      renderAt(`/investissement/${slug}`);
      await settle();

      const panel = detailPanel();
      expect(panel.textContent).not.toContain("n'est pas encore construit");
      // Something was drawn or something was said; an empty panel is the failure here.
      expect((panel.textContent ?? '').length).toBeGreaterThan(20);
    },
  );

  /* The sidebar leads back to the accounts home from every page, drawer included, so a
     category draws no link of its own above its heading: it cost a row of height at the
     top of every category for a door that was already there. */
  it('draws no link back to the wealth screen above a category', async () => {
    renderAt('/investissement');
    await settle();

    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Retour au patrimoine' })).toBeNull();
  });

  it('sends the reader back to the list rather than rendering an empty category', async () => {
    renderAt('/crypto/mouvements');
    await settle();

    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
  });

  /**
   * The add action left the sidebar for this page, so this is the only screen that
   * still carries it as its own primary control. What is held here is the pair a
   * label alone would not: that it is on the accounts home, and that it opens the
   * hub rather than one of its forms.
   */
  it('carries the add action at the head of the page, leading to the hub', async () => {
    renderAt('/patrimoine');
    await settle();

    const cta = screen.getByRole('link', { name: 'Compléter votre patrimoine' });
    expect(cta.getAttribute('href')).toBe('/ajouter');
    // Beside the title rather than lost in the page: the same header block.
    const heading = screen.getByRole('heading', { name: 'Patrimoine', level: 1 });
    expect(heading.parentElement!.parentElement!.contains(cta)).toBe(true);
  });

  it('keeps one single way to add on that screen', async () => {
    renderAt('/patrimoine');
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
describe('the wealth screen on a brand-new account', () => {
  beforeEach(() => {
    get.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/accounts') ? [] : answer(path)),
    );
  });

  it('shows only what is missing, and the button that fills it', async () => {
    renderAt('/patrimoine');
    await settle();

    expect(screen.getByText("Aucun compte pour l'instant")).toBeTruthy();
    const cta = screen.getByRole('link', { name: /Ajouter un compte ou une ligne/ });
    expect(cta.getAttribute('href')).toBe('/ajouter');
    // The one control on the page, so there is nothing to look past.
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});

/** The two accounts the last two blocks of this file open, as addresses. */
const PEA = '/investissement/compte/acc-1';
const LIVRET = '/livret/compte/acc-3';

/**
 * The level below: one account, on its own five tabs.
 *
 * What these hold the screen to is the shape rather than the drawing: that a compte is
 * an address and not a state, that its first tab lists what that one account holds and
 * nothing of its neighbours, that the way out leads up the path the reader came down,
 * and that a tab this account could never answer is neither drawn nor reachable.
 */
describe('an account of the wealth screen', () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('opens the account on a click on its row, at an address of its own', async () => {
    renderAt('/investissement');
    await settle();

    await click(screen.getByRole('link', { name: /PEA Banque du Toucan/ }));

    // The account's own heading, and the category's demoted to the way back.
    expect(screen.getByRole('heading', { name: 'PEA Banque du Toucan', level: 1 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Retour à Actions & Fonds' })).toBeTruthy();
  });

  it('lists in its first tab the lines of that account, and of it alone', async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('Mappemonde Actions');
    expect(panel.textContent).toContain('42,5');
    expect(panel.textContent).toContain('7 996,00');
    // The other account's line, which /positions answers with and this tab must not show.
    expect(panel.textContent).not.toContain('Mappemonde France');
  });

  it('carries four tabs when it holds lines, the first one named Lignes', async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    // Le meme onglet qu au-dessus, et un autre nom: une categorie liste des comptes, un
    // compte liste ses lignes. Un seul mot pour les deux listes en cachait une.
    //
    // "Lignes" et non "Actifs": sur cet ecran un actif est ce que le lecteur possede par
    // opposition a ce qu il doit -- c est le titre qui coiffe les categories sur
    // /patrimoine, en face de Passifs -- et "ligne" est deja le mot du produit pour un titre
    // detenu ("Vos lignes", "Ajouter une ligne", "Repartition par ligne").
    // Fiscalite parce que ce compte porte une plus-value latente, et Reglages parce que
    // tout compte a des reglages: la fiche, la date d ouverture, les frais de la
    // plateforme, le plafond et la zone de danger.
    expect(detailTabs().map((tab) => tab.textContent)).toEqual([
      'Lignes',
      'Mouvements',
      'Fiscalité',
      'Réglages',
    ]);
  });

  /**
   * Et les memes rangees qu une categorie, dans le meme ordre.
   *
   * C est tout l argument du composant partage: un lecteur qui descend d Actions & Fonds
   * a son PEA retrouve la performance au meme endroit, la repartition a cote et les frais
   * en bas. Une fiche de compte rangee autrement serait une seconde forme a apprendre
   * pour la meme question posee un cran plus bas.
   *
   * Les secteurs ne sont pas une quatrieme rangee: ils sont la seconde vue de la carte de
   * repartition, derriere son selecteur, et la seconde moitie de ce test le dit.
   */
  it("stacks the same rows on a securities account's own tab", async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    const order = ['Performance', 'Répartition par ligne', 'Frais courants'].map((name) =>
      cardOf(name),
    );
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    // Et ce que le compte tient reste entre les deux.
    expect(screen.getByRole('table', { name: 'Lignes' })).toBeTruthy();
  });

  it("gives the sectors the distribution card's second view, and not a row", async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    // Rien n annonce les secteurs tant que personne ne les demande...
    expect(screen.queryByRole('heading', { name: 'Exposition sectorielle' })).toBeNull();

    await click(screen.getByRole('button', { name: 'Par secteur' }));

    // ...et une fois demandes, ils remplacent la repartition par ligne au lieu de s y
    // ajouter: une carte, deux lectures d une meme question.
    expect(screen.getByRole('heading', { name: 'Exposition sectorielle' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Répartition par ligne' })).toBeNull();
  });

  /** The same claim one level down, over the two tabs a PEA shows. */
  it.each(['lignes', 'mouvements'])(
    'repond sur l onglet %s du compte, sans rien promettre',
    async (slug) => {
      renderAt(`${PEA}/${slug}`);
      await settle();

      const panel = detailPanel();
      expect(panel.textContent).not.toContain("n'est pas encore construit");
      expect((panel.textContent ?? '').length).toBeGreaterThan(20);
    },
  );

  it("opens the account's movements on its Mouvements tab", async () => {
    renderAt(`${PEA}/mouvements`);
    await settle();

    const panel = detailPanel();
    // The month as a heading, and the order under it: the shape the tab was asked for.
    expect(panel.querySelector('h2')!.textContent).toBe('Août 2026');
    expect(panel.textContent).toContain('Mappemonde Actions');
    expect(panel.textContent).toContain('250,00');
    // An order is corrected where it is read: the row's control is a button opening the
    // five fields of its lot here, and no longer a link to another page.
    expect(screen.getByLabelText(/^Corriger l'ordre du .* sur Mappemonde/).tagName).toBe('BUTTON');
    // The one link the tab draws is the way out to the ledger of operations, narrowed to
    // this account. Its own suite holds the address; here it is what says the row above is
    // not that link.
    expect([...panel.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/operations?compte=acc-1',
    ]);
  });

  it("opens the line's panel on its name, without leaving the account", async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    // A control and not a link: the panel opens here, so nothing leads away.
    const open = screen.getByRole('button', { name: /^Ouvrir la ligne Mappemonde/ });
    expect(open.getAttribute('href')).toBeNull();

    fireEvent.click(open);
    const dialog = screen.getByRole('dialog');
    // The security named, and the reading the panel exists for: what the line has been
    // worth. Nothing to type into, which is the whole of the panel now -- the orders are
    // a movement of the compte and the repair is a gesture on the row.
    expect(dialog.textContent).toContain('Mappemonde Actions');
    expect(dialog.textContent).toContain('Valeur dans le temps');
    expect(screen.queryByLabelText('Quantité')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Supprimer la ligne' })).toBeNull();
  });

  it("corrects the line from its row's pencil, without leaving the account", async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    fireEvent.click(screen.getByRole('button', { name: /^Corriger la ligne Mappemonde/ }));
    const dialog = screen.getByRole('dialog');
    // The line named, so the reader corrects a security and not a form, and the stored
    // values in the boxes rather than the rounded ones the row above shows.
    expect(dialog.textContent).toContain('Mappemonde Actions');
    expect(screen.getByLabelText<HTMLInputElement>('Quantité').value).toBe('42.5');
    expect(screen.getByLabelText<HTMLInputElement>('Montant investi').value).toBe('6000');
    // Deleting the line is offered from here, and asks before it happens.
    expect(screen.getByRole('button', { name: 'Supprimer la ligne' })).toBeTruthy();
  });

  it('offers to add a line to that account, with that account already picked', async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    const add = screen.getByRole('link', { name: 'Ajouter une ligne' });
    expect(add.getAttribute('href')).toBe('/ajouter/titres?account=acc-1');
  });

  it('calls the first tab Détails on an account with a stated balance, and hides two rows', async () => {
    renderAt(`${LIVRET}/details`);
    await settle();

    // "Lignes" ne decrirait rien ici: ce compte ne contient aucune ligne, sa valeur est
    // un solde saisi a la main, et ce que l onglet peut porter ce sont ses propres
    // informations. Une repartition diviserait ce solde par lui-meme et l analyse lirait
    // des secteurs de titres absents: ni l une ni l autre n aura jamais de reponse ici,
    // donc ni l une ni l autre n est dessinee. Reste la performance, qui en a une -- la
    // variation de la valeur, sans pourcentage -- et ce que le compte est.
    // Pas d onglet Fiscalite: sans ligne, il n y a aucune plus-value latente a estimer,
    // et un onglet sur rien promet une reponse et rend une excuse.
    expect(detailTabs().map((tab) => tab.textContent)).toEqual([
      'Détails',
      'Mouvements',
      'Réglages',
    ]);
    expect(screen.queryByRole('heading', { name: 'Répartition par ligne' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Frais courants' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Exposition sectorielle' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Performance' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Solde de ce compte' })).toBeTruthy();
    // La fiche n est plus ici: elle est sur Reglages, ou tous les comptes en ont une et
    // non les seuls comptes sans ligne.
    expect(screen.queryByRole('heading', { name: 'Fiche du compte' })).toBeNull();
  });

  it('carries the account sheet on Réglages, on an account that holds lines', async () => {
    renderAt(`${PEA}/reglages`);
    await settle();

    expect(screen.getByRole('heading', { name: 'Fiche du compte' })).toBeTruthy();
  });

  it('shows the balance of an account that carries one, and the way to state another', async () => {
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
  /* Les gestes sur l enveloppe elle-meme sont sur l onglet Reglages, et sur les deux
     formes de compte: celui qui tient des lignes comme celui dont la valeur est un solde
     saisi. Ils etaient au milieu du premier onglet, avec 800 px d analyse en dessous --
     une zone de danger se lit comme une fin d ecran, donc elle doit en etre une. */
  it("carries the account's gestures on the Réglages tab, in both shapes", async () => {
    for (const at of [`${LIVRET}/reglages`, `${PEA}/reglages`]) {
      cleanup();
      renderAt(at);
      await settle();
      expect(screen.getByRole('heading', { name: 'Gérer ce compte' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Archiver' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Supprimer' })).toBeTruthy();
      // Et la fiche, qui n existait que sur un compte sans ligne: un PEA n avait aucun
      // moyen de corriger sa banque.
      expect(screen.getByRole('heading', { name: 'Fiche du compte' })).toBeTruthy();
    }
  });

  it('opens the balance form on a click, and not before', async () => {
    renderAt(`${LIVRET}/details`);
    await settle();

    expect(screen.queryByLabelText('Montant')).toBeNull();
    await click(screen.getByRole('button', { name: 'Saisir un solde' }));
    expect(screen.getByLabelText('Montant')).toBeTruthy();
    expect(screen.getByLabelText('Date')).toBeTruthy();
  });

  it('walks back from the account to its category', async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    // Up the path the reader came down: the account names its category.
    await click(screen.getByRole('link', { name: 'Retour à Actions & Fonds' }));
    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
  });

  it('sends an account back to its category when the one asked for is not its own', async () => {
    // acc-3 is the livret: asked for under Actions & Fonds it must not be drawn there.
    renderAt('/investissement/compte/acc-3/lignes');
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
describe('the Performance tab of the wealth screen', () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  // One test below answers a truncated measure of its own; every other one is back on
  // the shared fixture straight after it.
  afterEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('measures a category whose flows are dated, ratio included', async () => {
    renderAt('/investissement/performance');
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

  // An account younger than the window it is read over: the route says which day it
  // could measure from, and the sentence names that day rather than "the period", which
  // here would be a year the account has not lived.
  it('names the day the measure starts from when the account is younger than the window', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes('/performance')
          ? { ...ACCOUNT_PERF, change: { ...ACCOUNT_PERF.change, from: '2026-06-30' } }
          : answer(path),
      ),
    );
    renderAt(`${PEA}/performance`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toMatch(/de gain depuis le 30.*2026/);
    expect(panel.textContent).not.toContain('de gain sur la période');
  });

  it('withholds the ratio on a category of stated balances, and says why', async () => {
    renderAt('/livret/performance');
    await settle();

    const panel = detailPanel();
    // The euro move of the value is a fact and stays; it is named as a variation.
    expect(panel.textContent).toContain('+500,00');
    expect(panel.textContent).toContain('de variation de la valeur sur la période');
    expect(panel.textContent).not.toContain('6,85');
    expect(panel.textContent).toContain('Aucun pourcentage ici');
    // Why, behind the mark on the figure itself.
    expect(within(panel).getByLabelText(/peut-être seulement reçu un virement/)).toBeTruthy();
    // Nothing claims an exclusion that did not happen.
    expect(panel.textContent).not.toContain('Hors vos versements');
    expect(panel.querySelector('svg')).toBeTruthy();
  });

  it('measures an account the same way, one level down', async () => {
    renderAt(`${PEA}/performance`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('+500,00');
    expect(panel.textContent).toContain('6,85');
    expect(panel.textContent).toContain('Hors vos versements de 500');
    expect(get.mock.calls.map((c) => c[0])).toContain('/accounts/acc-1/performance?window=1y');
  });

  it('withholds the ratio on an account the server says has no dated flows', async () => {
    renderAt(`${LIVRET}/performance`);
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('de variation de la valeur sur la période');
    expect(panel.textContent).toContain('Aucun pourcentage ici');
    expect(panel.textContent).not.toContain('10,00');
  });

  it('offers the seven periods and asks for the measure again on the chosen one', async () => {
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

describe('the Analyse tab of the wealth screen', () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('says what the rate is about, and judges it in words as much as in colour', async () => {
    renderAt('/investissement/analyse');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('0,25 %');
    // The judgement is a word before it is a colour, and the sentence beside it names
    // what the percentage is an average of rather than leaving the reader to assume.
    expect(panel.textContent).toContain('Optimisé');
    expect(panel.textContent).toContain('par an sur les fonds et actions de cette catégorie');
    expect(panel.textContent).toContain('80,0 %');
  });

  it('projects the cost of those fees, at the rate and over the term it states', async () => {
    renderAt('/investissement/analyse');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('de frais sur 20 ans');
    // 10 000 € charged 0.25 % for twenty years, which is the last point of the curve.
    expect(panel.textContent).toContain('500,00');
    expect(panel.textContent).toContain('0,25 % par an');
  });

  /**
   * Les secteurs sont la seconde vue de la carte de repartition, derriere son selecteur:
   * « par ligne » et « par secteur » sont deux lectures d une meme question -- de quoi
   * c est fait -- et un onglet sert une autre question, pas une autre vue.
   */
  async function bySector() {
    renderAt('/investissement/analyse');
    await settle();
    await click(screen.getByRole('button', { name: 'Par secteur' }));
  }

  it('names the first three sectors and folds the rest under one entry', async () => {
    await bySector();

    // The name of each share, which the legend draws over its two figures rather than
    // beside them: reading the row as one string would join a sector to its percentage.
    const shares = [...cardOf('Exposition sectorielle').querySelectorAll('li')].map((li) =>
      li.querySelector('.truncate')?.textContent?.replace(/\s+/g, ' ').trim(),
    );
    // Largest first as the server ranked them, then one line for the rest, so the four
    // still add up to the whole of what was analysed: 22 + 21 + 20 + 37. The tail is
    // last and says how many it holds -- this card sorts by weight, and a tail worth
    // 37 % handed in as an ordinary share would sort to the top and read as the largest
    // sector of the category.
    expect(shares.slice(0, 3)).toEqual(['Technologie', 'Finance', 'Industrie']);
    expect(shares[3]).toContain('2');
    expect(shares[3]).toContain('autres');
  });

  it('says what share of the invested value those sectors cover', async () => {
    await bySector();

    // The shares add up to 100 % of three quarters of the category, and the reader is
    // told which three quarters rather than left to read 31 % as 31 % of everything.
    expect(detailPanel().textContent).toContain(
      'Ces parts portent sur 75 % de la valeur investie de cette catégorie',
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
  it('draws no card for a geographic exposure', async () => {
    renderAt('/investissement/analyse');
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
  it('says in one sentence that a securities account with no line has nothing to analyse', async () => {
    renderAt('/investissement/compte/acc-2/lignes');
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

  it("reads an account's analysis at its own address, and not its category's", async () => {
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
describe('the first tab, as a table', () => {
  beforeEach(() => {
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

  it('carries the four reference columns, and the total at the head', async () => {
    renderAt('/investissement');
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
   * opposition a ce qu il doit -- le titre qui coiffe les categories sur /patrimoine, en
   * face de Passifs, et la phrase qui les separe ("Une dette n'est pas un actif").
   *
   * La ligne de total du meme tableau disait "3 actifs" au-dessus de trois comptes,
   * "1 actif" au-dessus d une ligne, et "2 actifs" au-dessus de deux dettes -- soit
   * exactement le contraire de cette phrase, sur le meme ecran. Elle compte desormais ce
   * qu elle a sous elle, et le mot vient du perimetre (`ListedThing`, dans
   * `wealthScreen.ts`, a cote des noms d onglets qui se decident au meme endroit).
   */
  it.each([
    ['/investissement', '2 comptes'],
    ['/passif', '1 compte'],
    [`${PEA}/lignes`, '1 ligne'],
  ])('compte ce que %s liste, et jamais des actifs', async (route, said) => {
    renderAt(route);
    await settle();

    const total = screen.getAllByRole('row')[1]!;
    expect(total.textContent).toContain('Total');
    expect(total.textContent).toContain(said);
    expect(total.textContent).not.toMatch(/actifs?/);
  });

  it("weights a total's percentage rather than averaging it", async () => {
    renderAt('/investissement');
    await settle();

    // +2 000 on 6 000 and -500 on 2 500: 1 500 over 8 500 is 17,65 %. The average of the
    // two rows would read 6,67 %, which is a figure no capital ever earned.
    const total = screen.getAllByRole('row')[1]!;
    expect(total.textContent).toContain('+1\u202f500,00');
    expect(total.textContent).toContain('+17,65');
    expect(total.textContent).not.toContain('6,67');
  });

  it("gives the passbook's variation in euros and refuses it the percentage", async () => {
    renderAt('/livret');
    await settle();

    // The euros are the move of a value and are true; the ratio would be a return, and
    // this account records neither a deposit nor a month of interest.
    const row = screen.getAllByRole('row').find((it) => it.textContent?.includes('Livret A'))!;
    expect(row.textContent).toContain('+200,00');
    expect(row.textContent).not.toContain('4,17');
  });

  it('draws no column nothing in that perimeter fills', async () => {
    renderAt('/livret');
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
  it('offers no grouping by type on a category that carries only one', async () => {
    renderAt('/livret');
    await settle();

    expect(screen.queryByRole('switch', { name: 'Grouper par type' })).toBeNull();
    // Et la liste est bien la: c est le controle qui manque, pas son tableau.
    expect(screen.getAllByRole('row').some((it) => it.textContent?.includes('Livret A'))).toBe(
      true,
    );
  });

  it('offers the grouping by type as soon as two types are on screen', async () => {
    renderAt('/investissement');
    await settle();

    // Un PEA et une assurance vie: la question "par type" a deux reponses, donc elle
    // vaut d etre posee.
    expect(screen.getByRole('switch', { name: 'Grouper par type' })).toBeTruthy();
  });

  it('groups by type on the toggle, each header carrying its own totals', async () => {
    renderAt('/investissement');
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

  it('folds a group without making it lose its figures', async () => {
    renderAt('/investissement');
    await settle();
    await click(screen.getByRole('switch', { name: 'Grouper par type' }));

    const fold = screen.getByRole('button', { name: /^Plier ou déplier PEA$/ });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    await click(fold);

    // The account is gone, the group's own figures are not: a fold that took its total
    // with it is a fold nobody would use twice.
    expect(screen.queryByRole('link', { name: /PEA Banque du Toucan/ })).toBeNull();
    expect(fold.closest('tr')!.textContent).toContain('8\u202f000,00');
  });

  it('searches what the row says, accents and case folded', async () => {
    renderAt('/investissement');
    await settle();

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'SERENIX' } });
    });
    await settle();

    expect(screen.queryByRole('link', { name: /PEA Banque du Toucan/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Sérénix AV/ })).toBeTruthy();
    // And the total follows the rows: a heading answering for rows nobody can see is a
    // table of money lying quietly.
    expect(screen.getAllByRole('row')[1]!.textContent).toContain('1 compte');
    expect(screen.getAllByRole('row')[1]!.textContent).toContain('2\u202f000,00');
  });

  it('offers the types actually present as filters, and narrows on the chosen one', async () => {
    renderAt('/investissement');
    await settle();

    await click(screen.getByRole('button', { name: 'Filtrer par Type' }));
    const choices = screen.getAllByRole('checkbox');
    expect(choices.length).toBe(2);

    await click(choices[0]!);
    // One type kept, and the chip says so rather than going back to reading "+ Type".
    expect(screen.getByRole('button', { name: 'Filtrer par Type' }).textContent).toBe('Type : 1');
    expect(screen.getAllByRole('row').length).toBe(3);
  });

  it('leads the account name to its own Lignes tab', async () => {
    renderAt('/investissement');
    await settle();

    expect(screen.getByRole('link', { name: /PEA Banque du Toucan/ }).getAttribute('href')).toBe(
      '/investissement/compte/acc-1/lignes',
    );
  });

  it('stops being a table when its card is too narrow for its columns', async () => {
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
    renderAt('/investissement');
    await settle();

    expect(screen.queryByRole('table')).toBeNull();
    const list = screen.getByRole('list', { name: 'Comptes' });
    expect(list.textContent).toContain('PEA Banque du Toucan');
    expect(list.textContent).toContain('8\u202f000,00');
    // Each figure still under the name of the column it came from, written out because a
    // record carries two moves of the same shape.
    expect(list.textContent).toContain('Plus-value');
    expect(list.textContent).toContain('Var. YTD');
  });

  it('says the quantity held under the name of the line, and not in a column', async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    const row = screen
      .getAllByRole('row')
      .find((it) => it.textContent?.includes('Mappemonde Actions'))!;
    expect(row.textContent).toContain('MAPM.ZZ');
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
 * `/investissement/comptes` disait "comptes" a la categorie et "comptes" a son
 * premier onglet. L onglet par defaut n ecrit plus son segment, donc la categorie seule
 * est cet ecran. Trois choses sont tenues ici, et la premiere n est pas negociable:
 * l ancienne forme longue reste une adresse valide et mene au meme ecran; le saut de
 * l une a l autre ne coute aucune entree d historique; et une seule des deux est jamais
 * ecrite, sinon deux adresses designent un ecran et le lecteur ne sait plus laquelle
 * partager.
 */
describe("a category's address", () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('shows the first tab without the address naming it', async () => {
    renderAt('/investissement');
    await settle();

    expect(landedOn).toBe('/investissement');
    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Comptes' }).getAttribute('aria-selected')).toBe('true');
  });

  it('rewrites the long form onto the short one, on the same screen', async () => {
    renderAt('/investissement/comptes');
    await settle();

    expect(landedOn).toBe('/investissement');
    expect(screen.getByRole('heading', { name: 'Actions & Fonds', level: 1 })).toBeTruthy();
    expect(detailPanel().textContent).toContain('PEA Banque du Toucan');
  });

  /**
   * Une seule forme est ecrite: la carte de la categorie et l onglet lui-meme pointent
   * tous deux la forme courte, et l autre onglet pend dessous.
   */
  it('writes only the short form, everywhere it is written', async () => {
    renderAt('/patrimoine');
    await settle();

    expect(screen.getByRole('link', { name: /Actions & Fonds/ }).getAttribute('href')).toBe(
      '/investissement',
    );

    cleanup();
    renderAt('/investissement');
    await settle();

    expect(detailTabs().map((tab) => tab.getAttribute('href'))).toEqual([
      '/investissement',
      '/investissement/mouvements',
    ]);
  });

  /**
   * L adresse du premier onglet est le prefixe de celle de l autre, donc sans `end` la
   * barre allumerait deux onglets a la fois depuis Mouvements.
   */
  it('lights one tab only, including from the tab hanging under the first', async () => {
    renderAt('/investissement/mouvements');
    await settle();

    const lit = detailTabs().filter((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(lit.map((tab) => tab.textContent)).toEqual(['Mouvements']);
  });

  it('rewrites a tab the category does not know onto the short form', async () => {
    renderAt('/livret/nimportequoi');
    await settle();

    expect(landedOn).toBe('/livret');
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
      renderAt(`/investissement/${slug}`);
      await settle();

      expect(landedOn).toBe('/investissement');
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

      expect(landedOn).toBe(`${PEA}/lignes`);
      expect(screen.getByRole('tab', { name: 'Lignes' }).getAttribute('aria-selected')).toBe(
        'true',
      );
      expect(screen.getByRole('heading', { name: 'Répartition par ligne' })).toBeTruthy();
    },
  );
});

/* -------------------------------------------------------------------------- */

/** The ledger of every operation, one of the two readings crossing the envelopes. */
describe('L adresse /operations', () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('draws the ledger of operations, and lights its tab', async () => {
    renderAt('/operations');
    await settle();

    // The view: its own heading, its operations, and the search box the account's tab has
    // not got. The count says the page held everything the set holds.
    expect(screen.getByRole('heading', { name: 'Vos opérations', level: 1 })).toBeTruthy();
    expect(screen.getByLabelText('Rechercher une opération')).toBeTruthy();
    expect(detailPanel().textContent).toContain('Cinéma');
    expect(detailPanel().textContent).toContain('Salaire');

    const lit = crossTabs().filter((tab) => tab.getAttribute('aria-selected') === 'true');
    expect(lit.map((tab) => tab.textContent)).toEqual(['Vos opérations']);
  });

  /**
   * A cold arrival, which is the one this screen used to answer with nothing: the reader
   * asks for `/operations` before anything has put the accounts in the cache, so the
   * screen draws its skeleton, and the skeleton has to hold the panel that is coming.
   *
   * Drawn from the panel's own sample answers: served the section's, the list stayed on
   * its loading state inside the skeleton, where a nested `GhostPage` renders nothing,
   * and the whole panel came out empty under a bar of three tabs.
   */
  it('draws the ledger in its skeleton when the accounts are not in yet', async () => {
    get.mockImplementation((path: string) =>
      path === '/accounts' ? new Promise<never>(() => {}) : Promise.resolve(answer(path)),
    );
    renderAt('/operations');
    await act(async () => {
      await new Promise((r) => setTimeout(r, GHOST_DELAY_MS + 60));
    });
    await settle();

    // The skeleton is `aria-hidden` and `inert`, so it answers no role query: it is read
    // off the document, which is also how a reader meets it -- as a picture.
    const drawn = document.querySelector('.ghost [role="tabpanel"]');
    expect(drawn?.textContent ?? '').toContain('Vos opérations');
    // The shape of what arrives, and not merely something rather than nothing: the search
    // box, and one row per operation the sample answer holds.
    expect(drawn!.querySelector('input[type="search"]')).toBeTruthy();
    expect(drawn!.querySelectorAll('tbody tr').length).toBe(OPERATIONS_FIXTURE.rows.length);
  });

  /* Unlike the lines beside it, this entry is drawn whatever the reader holds: the view has
     a first-run card of its own naming the gesture that fills it, so there is nothing to
     send back to the list. */
  it('stays offered to a reader who holds no line', async () => {
    renderAt('/patrimoine');
    await settle();

    expect(crossTabs().map((tab) => tab.textContent)).toContain('Vos opérations');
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
describe("the list of a category's accounts", () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => {
      if (path === '/accounts') {
        return Promise.resolve(
          ACCOUNTS.map((a) => (a.id === 'acc-3' ? { ...a, balanceAsOf: '2021-04-18' } : a)),
        );
      }
      return Promise.resolve(answer(path));
    });
  });

  it('ages a hand-typed balance beside its amount', async () => {
    renderAt('/livret');
    await settle();

    const spoken = screen.getByText(/Valeur saisie le/);
    expect(spoken.textContent).toContain('2021');
  });

  it("says nothing on a securities account, whose freshness is the prices' own", async () => {
    renderAt('/investissement');
    await settle();

    expect(screen.queryByText(/Valeur saisie le/)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
