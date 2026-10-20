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
  summary: { unrealized: '0.00', realized: null, total: null },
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
      quantity: '42.5',
      quantityFromLots: false,
      costBasis: '6000.00',
      costBasisUnit: '141.17',
      price: '188.14',
      value: '7996.00',
      priceDate: '2026-08-07',
      worthlessAt: null,
      quoteCurrency: null,
      weight: 53.3,
      gainAbs: '1996.00',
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
      quantity: '10',
      quantityFromLots: false,
      costBasis: null,
      costBasisUnit: null,
      price: '200',
      value: '2000.00',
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
  // The store is one Map for the whole file, so a test that picks a drawing would open
  // every test after it on that drawing instead of on the band.
  localStorage.removeItem('badlen:pref:wealthShape');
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
  /* Ranked by weight, which is how the route hands them over
     (`scope-analysis.service.ts` sorts on `pct` before answering). Five of them, close enough together that the two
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
    // acc-2 is the assurance-vie: it holds lines by nature and holds none right now,
    // which is the one case where the Analyse tab opens on a sentence.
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

  /**
   * The screen opens on what the reader owns, and on nothing the page beside it already
   * says. The card that used to lead here is the dashboard's own, the same component fed
   * by the same answer, so a reader walking from one to the other met the same curve
   * twice and read the categories below the fold. It is drawn on the dashboard and here
   * no longer; the window chips and the request behind them went with it, since the curve
   * was the only thing on this page that ever read either.
   */
  it('opens on the categories, with the dashboard curve drawn on the dashboard only', async () => {
    renderAt('/patrimoine');
    await settle();

    // The gross/net switch and the seven windows are what identified that card.
    expect(screen.queryByRole('button', { name: /Patrimoine net/ })).toBeNull();
    for (const label of ['1J', '7J', '1M', '3M', 'YTD', '1A', 'Tout']) {
      expect(screen.queryByRole('button', { name: label })).toBeNull();
    }
    // And the answer it was drawn from is not asked for at all: this screen's home reads
    // the accounts, and the curve was the one caller of /dashboard under it.
    expect(
      get.mock.calls.map((c) => c[0] as string).filter((p) => p.startsWith('/dashboard')),
    ).toEqual([]);

    // What the reader meets instead, from the first pixel of the page.
    expect(screen.getByRole('heading', { name: 'Actifs', level: 2 })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Passifs', level: 2 })).toBeTruthy();
  });

  it('files the asset categories under Actifs, and the debt outside', async () => {
    renderAt('/patrimoine');
    await settle();

    const assets = screen.getByRole('heading', { name: 'Actifs', level: 2 });
    const liabilities = screen.getByRole('heading', { name: 'Passifs', level: 2 });
    const cardsUnder = (heading: HTMLElement) =>
      [...heading.parentElement!.querySelectorAll('a')].map((a) => a.textContent ?? '');

    expect(cardsUnder(assets).some((c) => c.includes('Actions & fonds'))).toBe(true);
    expect(cardsUnder(assets).some((c) => c.includes('Livrets'))).toBe(true);
    // The one thing that must never be counted as something the reader owns.
    expect(cardsUnder(assets).some((c) => c.includes('Prêts'))).toBe(false);
    expect(cardsUnder(liabilities).some((c) => c.includes('Prêts'))).toBe(true);
  });

  /**
   * The order of the statement, and where it comes from.
   *
   * Two orders, one inside the other. The pockets run from the money nearest to hand to
   * the money furthest from it and never by their weight, so a reader finds the same
   * pocket in the same place whatever a figure has done. Inside one, the heaviest family
   * leads, which is what makes the running share beside it a ranking.
   */
  it('groups the families in pockets, nearest to hand first', async () => {
    renderAt('/patrimoine');
    await settle();

    const assets = screen.getByRole('heading', { name: 'Actifs', level: 2 });
    const read = assets.parentElement!.textContent ?? '';
    // The passbooks weigh 5 000 against the equities' 10 000, and still come first: they
    // are the pocket the reader can spend this week.
    expect(read.indexOf('Disponible')).toBeLessThan(read.indexOf('Investi'));
    expect(read.indexOf('Livrets')).toBeLessThan(read.indexOf('Actions & fonds'));
  });

  it('says on the row, before any click, what the family weighs and how many it holds', async () => {
    renderAt('/patrimoine');
    await settle();

    const row = screen.getByRole('link', { name: /Actions & fonds/ }).closest('tr')!;
    // 8 000 + 2 000, and the two accounts that make it up.
    expect(row.textContent).toContain('10\u202f000,00');
    expect(row.textContent).toContain('2 comptes');
    // Its share of the assets, which the debt is not part of: 10 000 / 15 000. And the
    // running share, which has reached everything by the last row of the statement.
    expect(row.textContent).toMatch(/67\s%/);
    expect(row.textContent).toMatch(/100,0\s%/);
  });

  /**
   * The same five figures on a phone, where five columns do not fit: the record shape of
   * `recordList.tsx`, each figure carrying the name of the column it came from. Measured
   * on the card and not on the window, so this is a narrow card and not a narrow screen.
   */
  it('stacks the same figures when the card is too narrow for columns', async () => {
    Element.prototype.getBoundingClientRect = () =>
      ({
        width: 360,
        height: 288,
        top: 0,
        left: 0,
        right: 360,
        bottom: 288,
        x: 0,
        y: 0,
      }) as DOMRect;
    renderAt('/patrimoine');
    await settle();

    expect(document.querySelector('table')).toBeNull();
    const row = screen.getByRole('link', { name: /Actions & fonds/ }).closest('li')!;
    expect(row.textContent).toContain('10\u202f000,00');
    expect(row.textContent).toContain('2 comptes');
    expect(row.textContent).toMatch(/cumul\s100,0\s%/);
  });

  /**
   * The figure the screen never used to give at all: eight cards, and the reader adding
   * them up in their head. Gross, debts and net, derived from the same accounts as the
   * rows under them rather than from `/dashboard`, so the lead cannot disagree with them.
   */
  it('leads with the net worth, and says what it is made of', async () => {
    renderAt('/patrimoine');
    await settle();

    const lead = screen.getByText('Patrimoine net').parentElement!;
    // 15 000 of assets against 40 000 owed: this household is 25 000 in the red.
    expect(lead.textContent).toContain('-25\u202f000,00');
    expect(lead.textContent).toContain('15\u202f000,00');
    expect(lead.textContent).toContain('40\u202f000,00');
  });

  /**
   * One scale for the three pockets, which is the whole of what the old rail could not do:
   * it cut itself into twenty segments with a floor at one lit, so everything under 2,5 %
   * came out the same length. These two are a third and two thirds, drawn as a third and
   * two thirds, and each writes what it is inside itself.
   *
   * The band is the card's own direct child, which is what tells it from the chips above
   * it: their glyphs are hidden from the reading order too, several levels further down.
   */
  it('draws the band on one scale, each segment carrying its own name and share', async () => {
    renderAt('/patrimoine');
    await settle();

    const lead = screen.getByText('Patrimoine net').parentElement!;
    const segments = [...lead.querySelector(':scope > [aria-hidden]')!.children] as HTMLElement[];
    // Heaviest first, which the maintainer asked for: the band is read as a ranking, and the
    // statement under it is what keeps the fixed order.
    expect(segments.map((s) => Number.parseFloat(s.style.flexGrow).toFixed(2))).toEqual([
      '0.67',
      '0.33',
    ]);
    expect(segments.map((s) => s.textContent)).toEqual(['Investi · 67 %', 'Disponible · 33 %']);
  });

  /**
   * And the legend under it, which carries exactly what the band could not say.
   *
   * At 640px both segments hold their own line and the legend is not drawn at all; at
   * 360px a third of the band is 119px, under the 128 a line needs, and that one pocket
   * and no other drops into the legend. A legend repeating what is already written inside
   * the drawing is the noise it was cut down to remove.
   */
  it('names under the band the pockets too narrow to name themselves, and only those', async () => {
    Element.prototype.getBoundingClientRect = () =>
      ({
        width: 360,
        height: 288,
        top: 0,
        left: 0,
        right: 360,
        bottom: 288,
        x: 0,
        y: 0,
      }) as DOMRect;
    renderAt('/patrimoine');
    await settle();

    const lead = screen.getByText('Patrimoine net').parentElement!;
    const band = lead.querySelector(':scope > [aria-hidden]')!;
    expect([...band.children].map((s) => s.textContent)).toEqual(['Investi · 67 %', '']);
    expect(band.nextElementSibling!.textContent).toBe('Disponible · 33 %');
  });

  /** The same band at a width where nothing is missing: no legend under it at all. */
  it('draws no legend when every segment holds its own name', async () => {
    renderAt('/patrimoine');
    await settle();

    const lead = screen.getByText('Patrimoine net').parentElement!;
    const band = lead.querySelector(':scope > [aria-hidden]')!;
    expect(band.nextElementSibling!.className).toContain('measure-line');
  });

  /**
   * Two drawings of the same assets, and one chip each. The band leads because it is the
   * pocket view, where no share is minuscule; the mosaic is the one that gives every
   * family an area to the euro, and the reader asks for it.
   */
  it('swaps the drawing for the one the chips name, and remembers the pick', async () => {
    renderAt('/patrimoine');
    await settle();

    const drawing = () =>
      screen.getByText('Patrimoine net').parentElement!.querySelector(':scope > [aria-hidden]')!;
    // Two pockets held, so two segments.
    expect(drawing().children).toHaveLength(2);
    expect(drawing().nextElementSibling!.className).toContain('measure-line');

    await click(screen.getByRole('button', { name: /La mosaïque/ }));

    // recharts measures a box of zero here and draws no tile, so what says the drawing
    // changed is the frame it draws into and the legend of every family under it.
    expect(drawing().className).toContain('h-44');
    expect(drawing().nextElementSibling!.textContent).toContain('Actions & fonds');
    expect(localStorage.getItem('badlen:pref:wealthShape')).toBe('"mosaic"');
  });

  /**
   * And a pick naming a drawing this build no longer offers costs the reader the default
   * and never an empty card: that is what makes withdrawing one of the two an entry
   * removed from a list rather than a migration, which is what the wall got on
   * 2026-10-20.
   */
  it('falls back on the band when the stored drawing is gone', async () => {
    localStorage.setItem('badlen:pref:wealthShape', '"camembert"');
    renderAt('/patrimoine');
    await settle();

    const lead = screen.getByText('Patrimoine net').parentElement!;
    const band = lead.querySelector(':scope > [aria-hidden]')!;
    expect([...band.children].map((s) => s.textContent)).toEqual([
      'Investi · 67 %',
      'Disponible · 33 %',
    ]);
  });

  it('opens the category on a click and lists its accounts with their amounts', async () => {
    renderAt('/patrimoine');
    await settle();

    await click(screen.getByRole('link', { name: /Actions & fonds/ }));

    expect(screen.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeTruthy();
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

    // "Comptes" and not "Actifs": at this level the tab lists the category's accounts, and
    // an account is what the reader opens by clicking one of its rows. Two tabs and not
    // five: Performance, Analyse and Distribution are rows of the first.
    expect(detailTabs().map((tab) => tab.textContent)).toEqual(['Comptes', 'Mouvements']);
    expect(screen.getByRole('tab', { name: 'Comptes' }).getAttribute('aria-selected')).toBe('true');
  });

  /**
   * The three rows of the first tab, top to bottom.
   *
   * The whole shape of the screen, read here rather than off a screenshot: the band
   * (performance and distribution), the list of accounts, then what the category costs
   * and what it is made of. A row put somewhere else passes every content assertion in
   * this file without a word.
   */
  it('stacks the three rows of the first tab in the order it states', async () => {
    renderAt('/investissement');
    await settle();

    // Three rows and not four cards: the sector exposure is a view of the distribution
    // card behind its selector, and the bottom row carries only what answers another
    // question, which is what holding costs.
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
    // And the list of accounts sits between the band and the analysis, the one place
    // where what the reader came to read row by row belongs. An account is a record of
    // the list rather than a table row here: the width jsdom reports is under what six
    // columns ask for, so the record list is what gets drawn, which is a detail of this
    // file rather than of the screen.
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
   * A category no account of which holds lines has no Analyse row.
   *
   * What that row can compute is ongoing charges and a sector exposure, two properties of
   * held securities. A passbook holds none, so the question does not exist and neither
   * does the row. The rule is read off the accounts and never off the category's name:
   * the day a passbook held lines the row would come back without this file moving. The
   * tabs do not move either: there are two of them whatever the category holds.
   */
  it('takes the Analyse row away from a category that holds no security', async () => {
    renderAt('/livret');
    await settle();

    expect(detailTabs().map((tab) => tab.textContent)).toEqual(['Comptes', 'Mouvements']);
    expect(screen.queryByRole('heading', { name: 'Frais courants' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Exposition sectorielle' })).toBeNull();
    // The other two rows are there, and the list has moved up under the band.
    expect(screen.getByRole('heading', { name: 'Performance' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Répartition par compte' })).toBeTruthy();
  });

  /**
   * Every tab draws or says something, and none of them promises. A third tab added to
   * `detailTabs` lands here with nothing behind it and fails under its own name.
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

    expect(screen.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeTruthy();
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
    expect(screen.getByRole('link', { name: 'Retour à Actions & fonds' })).toBeTruthy();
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

    // The same tab as above under another name: a category lists accounts, an account
    // lists its lines. One word for both lists hides one of them.
    //
    // "Lignes" and not "Actifs": on this screen an asset is what the reader owns as
    // against what they owe, which is the heading over the categories on /patrimoine,
    // facing Passifs. "Ligne" is already the product's word for a security
    // detenu ("Vos lignes", "Ajouter une ligne", "Repartition par ligne").
    // Fiscalité because this account carries a latent gain, and Réglages because every
    // account has settings: the record, the opening date, the platform's fees, the cap
    // and the danger zone.
    expect(detailTabs().map((tab) => tab.textContent)).toEqual([
      'Lignes',
      'Mouvements',
      'Fiscalité',
      'Réglages',
    ]);
  });

  /**
   * And the same rows as a category, in the same order.
   *
   * That is the whole argument for the shared component: a reader going down from Actions
   * & Fonds to their PEA finds the performance in the same place, the distribution beside
   * it and the fees at the bottom. An account sheet laid out differently is a second
   * shape to learn for the same question asked one level down.
   *
   * The sectors are not a fourth row: they are the distribution card's second view behind
   * its selector, which the second half of this test says.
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
    // And what the account holds stays between the two.
    expect(screen.getByRole('table', { name: 'Lignes' })).toBeTruthy();
  });

  it("gives the sectors the distribution card's second view, and not a row", async () => {
    renderAt(`${PEA}/lignes`);
    await settle();

    // Nothing announces the sectors while nobody asks for them...
    expect(screen.queryByRole('heading', { name: 'Exposition sectorielle' })).toBeNull();

    await click(screen.getByRole('button', { name: 'Par secteur' }));

    // ...and once asked for they replace the per-line distribution rather than joining
    // it: one card, two readings of one question.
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
    // worth. Nothing to type into, which is the whole of the panel now, the orders are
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

    // "Lignes" would describe nothing here: this account holds no line, its value is a
    // balance typed by hand, and what the tab can carry is its own facts. A distribution
    // would divide that balance by itself and the analysis would read sectors of absent
    // securities, so neither will ever have an answer and neither is drawn. What is left
    // is the performance, which does have one, the change in value without a percentage,
    // and what the account is.
    // No Fiscalité tab: with no line there is no latent gain to estimate, and a tab over
    // nothing promises an answer and gives back an excuse.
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
    // The record is not here: it is on Réglages, where every account has one rather than
    // only the accounts holding no line.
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
  /* The gestures on the envelope itself are on the Réglages tab, on both shapes of
     account: the one holding lines and the one whose value is a typed balance. In the
     middle of the first tab they sit over 800 px of analysis, and a danger zone reads as
     the end of a screen, so it has to be one. */
  it("carries the account's gestures on the Réglages tab, in both shapes", async () => {
    for (const at of [`${LIVRET}/reglages`, `${PEA}/reglages`]) {
      cleanup();
      renderAt(at);
      await settle();
      expect(screen.getByRole('heading', { name: 'Gérer ce compte' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Archiver' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Supprimer' })).toBeTruthy();
      // And the record, which on the first tab exists only on an account holding no
      // line, leaving a PEA no way to correct its bank.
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
    await click(screen.getByRole('link', { name: 'Retour à Actions & fonds' }));
    expect(screen.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeTruthy();
  });

  it('sends an account back to its category when the one asked for is not its own', async () => {
    // acc-3 is the livret: asked for under Actions & fonds it must not be drawn there.
    renderAt('/investissement/compte/acc-3/lignes');
    await settle();

    expect(screen.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Livret A', level: 1 })).toBeNull();
  });
});

/**
 * The Performance tab, at both levels, and what it refuses to say.
 *
 * The figure is Modified Dietz: the value's move less the money the reader moved, over
 * the capital that was really at work. What these hold is the part a screenshot cannot
 * prove: that the same component answers a category and an account, that the euros and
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

  it('offers the ten periods and asks for the measure again on the chosen one', async () => {
    renderAt(`${PEA}/performance`);
    await settle();

    // The ten the shared selector offers, "Tout" included: the same control as the bar
    // at the top of the screen, so a reader whose stored default is Tout finds it chosen.
    // Spelt-out names, because a list has the room a chip never had.
    const open = async () => {
      await click(screen.getByRole('button', { name: 'Période mesurée' }));
      return screen.getByRole('listbox', { name: 'Période mesurée' });
    };
    const list = await open();
    const options = [...list.querySelectorAll('[role="option"]')];
    expect(options.map((o) => o.firstElementChild?.textContent)).toEqual([
      '1 jour',
      '7 jours',
      '1 mois',
      '3 mois',
      'Depuis janvier',
      '1 an',
      '2 ans',
      '3 ans',
      '5 ans',
      'Tout',
    ]);
    expect(
      options.find((o) => o.getAttribute('aria-selected') === 'true')?.firstElementChild
        ?.textContent,
    ).toBe('1 an');

    await click(screen.getByRole('option', { name: /3 mois/ }));
    expect(get.mock.calls.map((c) => c[0])).toContain('/accounts/acc-1/performance?window=3m');

    // A window added to the shared list is a window this route has to answer for, and the
    // three long ones are new addresses on an API that refuses what it has no window for.
    await open();
    await click(screen.getByRole('option', { name: /5 ans/ }));
    expect(get.mock.calls.map((c) => c[0])).toContain('/accounts/acc-1/performance?window=5y');
  });

  /**
   * And the eleventh answer, which is not one of the ten: two days typed at the foot of
   * the same list. The route is asked for the pair rather than for a window, which is
   * what makes this tab honour a period no shortcut can express.
   */
  it('measures the account over two days typed at the foot of the list', async () => {
    renderAt(`${PEA}/performance`);
    await settle();

    await click(screen.getByRole('button', { name: 'Période mesurée' }));
    await click(screen.getByRole('button', { name: 'Choisir les dates…' }));
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Du'), { target: { value: '12/03/2026' } });
      fireEvent.change(screen.getByLabelText('Au'), { target: { value: '04/08/2026' } });
    });
    await click(screen.getByRole('button', { name: 'Appliquer' }));

    expect(get.mock.calls.map((c) => c[0])).toContain(
      '/accounts/acc-1/performance?from=2026-03-12&to=2026-08-04',
    );
    // And the trigger reads the period rather than the shortcut it replaced.
    expect(screen.getByRole('button', { name: 'Période mesurée' }).textContent).toContain(
      '12 mars 2026 – 04 août 2026',
    );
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
   * The sectors are the distribution card's second view, behind its selector: by line and
   * by sector are two readings of one question, what this is made of, and a tab serves
   * another question rather than another view.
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
    // last and says how many it holds, this card sorts by weight, and a tail worth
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
   * Geographic exposure has no source in this product, and a full-height card saying so
   * draws on the category and on each of its securities accounts. The rule of this file
   * settles it: a block drawn over nothing promises an answer and gives back an excuse.
   */
  it('draws no card for a geographic exposure', async () => {
    renderAt('/investissement/analyse');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).not.toContain('Exposition géographique');
    expect(panel.textContent).not.toContain('attend une source');
    // What is left is what has an answer: the cost and the composition.
    expect(panel.textContent).toContain('Frais courants');
    expect(panel.textContent).toContain('Exposition sectorielle');
  });

  /**
   * An account that will hold securities and holds none yet keeps its tab and opens it on
   * a sentence: the question makes sense here, it simply has no answer yet. That is what
   * separates it from a category of passbooks, which has no Analyse tab at all because
   * the question will never arise there.
   */
  it('says in one sentence that a securities account with no line has nothing to analyse', async () => {
    renderAt('/investissement/compte/acc-2/lignes');
    await settle();

    const panel = detailPanel();
    expect(panel.textContent).toContain('ne détient aucune ligne');
    // Not three cards of zeros: no bar and no threshold to judge against. The sentence
    // is the whole of the row, so the row holds no chart either, asserted on the row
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
    // for, in the word for what they are. These rows are accounts, so it counts
    // comptes; a fixed word would say "2 actifs" whatever it was over.
    const rows = screen.getAllByRole('row');
    expect(rows[1]!.textContent).toContain('Total');
    expect(rows[1]!.textContent).toContain('2 comptes');
    expect(rows[1]!.textContent).toContain('10\u202f000,00');
  });

  /**
   * The word "actif" names one thing on this screen: what the reader owns as against what
   * they owe. It is the heading over the categories on /patrimoine, facing Passifs, and
   * the sentence that separates them ("Une dette n'est pas un actif").
   *
   * A total row that names what it counts itself says "3 actifs" over three comptes,
   * "1 actif" over one ligne and "2 actifs" over two dettes, which is the opposite of
   * that sentence on the same screen. It counts what is under it instead, and the word
   * comes from the perimeter (`ListedThing`, in `wealthScreen.ts`, beside the tab names
   * decided in the same place).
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
   * The "Grouper par type" switch is read off the rows on display.
   *
   * Grouping by type a category carrying one type gives a single header over the whole
   * list: a control that can teach nothing. So it goes, and it comes back by itself the
   * day the category gains a second type, with no list of deserving categories kept up
   * to date anywhere.
   */
  it('offers no grouping by type on a category that carries only one', async () => {
    renderAt('/livret');
    await settle();

    expect(screen.queryByRole('switch', { name: 'Grouper par type' })).toBeNull();
    // And the list is there: it is the control that is missing, not its table.
    expect(screen.getAllByRole('row').some((it) => it.textContent?.includes('Livret A'))).toBe(
      true,
    );
  });

  it('offers the grouping by type as soon as two types are on screen', async () => {
    renderAt('/investissement');
    await settle();

    // A PEA and an assurance-vie: the "by type" question has two answers, so it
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
    expect(screen.getByRole('button', { name: 'Filtrer par Type' }).textContent).toBe(
      'Type\u202f: 1',
    );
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
 * A category's address, which does not carry one word twice.
 *
 * `/investissement/comptes` says "comptes" for the category and "comptes" for its first
 * tab. The default tab writes no segment, so the category alone is that screen. Three
 * things are held here, and the first is not negotiable: the old long form stays a valid
 * address and leads to the same screen; jumping from one to the other costs no history
 * entry; and only one of the two is ever written, or two addresses name one screen and
 * the reader no longer knows which to share.
 */
describe("a category's address", () => {
  beforeEach(() => {
    get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  });

  it('shows the first tab without the address naming it', async () => {
    renderAt('/investissement');
    await settle();

    expect(landedOn).toBe('/investissement');
    expect(screen.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Comptes' }).getAttribute('aria-selected')).toBe('true');
  });

  it('rewrites the long form onto the short one, on the same screen', async () => {
    renderAt('/investissement/comptes');
    await settle();

    expect(landedOn).toBe('/investissement');
    expect(screen.getByRole('heading', { name: 'Actions & fonds', level: 1 })).toBeTruthy();
    expect(detailPanel().textContent).toContain('PEA Banque du Toucan');
  });

  /**
   * One form is written: the category's card and the tab itself both point at the short
   * form, and the other tab hangs under it.
   */
  it('writes only the short form, everywhere it is written', async () => {
    renderAt('/patrimoine');
    await settle();

    expect(screen.getByRole('link', { name: /Actions & fonds/ }).getAttribute('href')).toBe(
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
   * The first tab's address is a prefix of the other's, so without `end` the bar would
   * light two tabs at once from Mouvements.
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
   * The three withdrawn addresses, which lead to the screen that took their content.
   *
   * Performance, Analyse and Distribution were tabs of their own long enough to be in
   * bookmarks and in links people sent. Each is a row of the first tab now, so each has
   * to lead there rather than error or bounce onto the list of categories. Nothing was
   * added for it: the same branch answers an unknown slug, and this test is what says it
   * covers these three.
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
      // And what the address promised is on that screen.
      expect(screen.getByRole('heading', { name: 'Performance' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Répartition par compte' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Frais courants' })).toBeTruthy();
    },
  );

  /** The same one level down, where another branch does the redirecting. */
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
    // off the document, which is also how a reader meets it, as a picture.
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
