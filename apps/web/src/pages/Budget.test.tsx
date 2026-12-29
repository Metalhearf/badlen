import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';

installLocalStorage();

const { get, patch } = await import('../test/doubles/api');

const { Budget, sankeyLeftMargin } = await import('./Budget');
const { ACCOUNTS_OPERATIONS_PATH } = await import('../lib/wealthAddress');
const i18n = (await import('../i18n')).default;

const BUDGET = {
  period: { start: '2026-07-01', end: '2026-07-31' },
  accounts: [{ id: 'a1', name: 'Compte courant', institution: null }],
  accountId: null,
  income: '3000.00',
  expenses: '2000.00',
  available: '1000.00',
  savingsRate: 33,
  expensesByCategory: [],
  incomeBySource: [],
  recurring: [],
  dismissedRecurring: [] as string[],
  upcoming: [] as { date: string; label: string; amount: string; cycle: number }[],
  dailyVariable: '0.00',
  sankey: { nodes: [], links: [] },
};

/** The same payload once the API has divided the period into months. */
const AVERAGED = {
  ...BUDGET,
  period: { start: '2026-04-21', end: '2026-07-21' },
  averaging: {
    months: '3.03',
    income: { perMonth: '989.34', delta: '-210.66' },
    expenses: { perMonth: '659.56', delta: '159.56' },
  },
};

/** One checking account, the balance the projection starts from. */
const CHECKING = [
  { id: 'a1', type: 'checking', archived: false, valueEur: '2500.00' },
  { id: 'a2', type: 'savings', archived: false, valueEur: '9000.00' },
];

/** One monthly point per requested month, so the span is visible in the payload too. */
function seriesOf(months: number) {
  return Array.from({ length: months }, (_, i) => ({
    month: `2026-${String((i % 12) + 1).padStart(2, '0')}`,
    income: 3000,
    expenses: 2000,
    savingsRate: 33,
  }));
}

/** Answer both queries, reading the requested span off the series URL. */
function route(path: string) {
  const m = /\/budget\/series\?months=(\d+)/.exec(path);
  if (m) return Promise.resolve(seriesOf(Number(m[1])));
  if (path === '/accounts') return Promise.resolve(CHECKING);
  return Promise.resolve(BUDGET);
}

/** The same, but with the budget answer the API gives for a period over a month. */
function routeAveraged(path: string) {
  const m = /\/budget\/series\?months=(\d+)/.exec(path);
  if (m) return Promise.resolve(seriesOf(Number(m[1])));
  if (path === '/accounts') return Promise.resolve(CHECKING);
  return Promise.resolve(AVERAGED);
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Budget />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** The series spans the page asked for, oldest call first. */
function requestedSpans(): number[] {
  return get.mock.calls
    .map((call) => /\/budget\/series\?months=(\d+)/.exec(String(call[0]))?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number);
}

/** The shared period selector, and the four periods this screen puts in it. */
function openPeriods() {
  fireEvent.click(screen.getByRole('button', { name: /, Période affichée$/ }));
}

function pickPeriod(label: string) {
  openPeriods();
  fireEvent.click(screen.getByText(label));
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Budget: the trends block follows the period selector', () => {
  it('names the period shown and follows the chip past the floor', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    // The default chip is 1M, which is below the floor: six months are drawn and the
    // sentence says why, so pressing 1M and seeing nothing move is explained.
    expect(await screen.findByText(/Les 6 derniers mois : en deçà/)).toBeTruthy();
    expect(requestedSpans()).toContain(6);

    // 1A is above the floor, so the block follows.
    pickPeriod('1 an');
    expect(await screen.findByText('Les 12 derniers mois, soit la période choisie.')).toBeTruthy();
    expect(requestedSpans()).toContain(12);

    // 3M is under the floor again, and lands back on the floor rather than on three.
    pickPeriod('3 mois');
    expect(await screen.findByText(/Les 6 derniers mois : en deçà/)).toBeTruthy();
    expect(requestedSpans()).not.toContain(3);
  });

  it('keeps its fixed span on a custom period, and says so', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    // A custom range says nothing about how many months to trend over, so the block
    // keeps the span it always had.
    openPeriods();
    fireEvent.click(screen.getByRole('button', { name: 'Choisir les dates…' }));
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: '12/03/2026' } });
    fireEvent.change(screen.getByLabelText('Au'), { target: { value: '04/08/2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }));

    expect(
      await screen.findByText(/Les 24 derniers mois\. Une période personnalisée/),
    ).toBeTruthy();
    expect(requestedSpans()).toContain(24);
  });

  /**
   * The shared selector carries the ten windows of the rest of the app; this screen hands
   * it four of its own, because a day is no budget and six months is.
   */
  it('offers the four periods of this screen and not the ten of the others', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    openPeriods();
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.firstChild?.textContent)).toEqual([
      '1 mois',
      '3 mois',
      '6 mois',
      '1 an',
    ]);
    // And each still says the day it reaches back to, as the ten do elsewhere.
    expect(options.every((o) => /^depuis le /.test(o.lastChild?.textContent ?? ''))).toBe(true);
  });
});

describe('Budget: the month alignment switch', () => {
  /* Audit finding: "1 mois" stayed on the trigger while the figures covered two months. */
  it('names the month each period starts in once it is on', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    fireEvent.click(screen.getByRole('button', { name: 'Aligné sur le début du mois' }));
    openPeriods();
    const names = screen.getAllByRole('option').map((o) => o.firstChild?.textContent);
    expect(names.every((n) => /^\d+ (mois|an) · depuis \S+ \d{4}$/.test(n ?? ''))).toBe(true);
  });
});

describe('Budget: the monthly reading beside the total', () => {
  it('shows the average, its gap to the last month and the rule behind it', async () => {
    get.mockImplementation(routeAveraged);
    renderPage();
    await screen.findByText('Entrées');

    // The total stays where it was; the per-month figure sits under it.
    expect(screen.getAllByText('3 000,00 €').length).toBeGreaterThan(0);
    expect(screen.getByText('989,34 € par mois')).toBeTruthy();
    expect(screen.getByText('659,56 € par mois')).toBeTruthy();

    // The gap to the last month, direction first, so nothing is left to work out.
    expect(screen.getByText('Dernier mois : 210,66 € au-dessus de cette moyenne')).toBeTruthy();
    expect(screen.getByText('Dernier mois : 159,56 € sous cette moyenne')).toBeTruthy();

    // The divisor and the rule for an unfinished month, both on screen.
    expect(screen.getByText(/la durée réelle de la période \(3,0 mois\)/)).toBeTruthy();
    expect(screen.getByLabelText(/que pour les jours écoulés/)).toBeTruthy();
  });

  it('shows nothing at all when the period does not exceed one month', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Entrées');

    // The API sends no averaging block for a period of a month, and the page adds
    // nothing of its own: the stat row is the four figures it has always been.
    expect(screen.getAllByText('3 000,00 €').length).toBeGreaterThan(0);
    expect(screen.queryByText(/par mois/)).toBeNull();
    expect(screen.queryByText(/(dessus|dessous) du dernier mois/)).toBeNull();
  });
});

/**
 * The recurring card is the one block on this page that does not follow the window
 * chips: the API reads a cadence over its own years of history, because a one-month
 * period cannot hold one. A charge may come every month or every few, so a row says
 * what one charge costs when its cycle is not the usual one, and the two columns bring
 * every row to what it costs a month and a year.
 */
describe('Budget: the recurring expenses', () => {
  const WITH_RECURRING = {
    ...BUDGET,
    recurring: [
      {
        label: 'Prêt immobilier',
        amount: '865.00',
        cycle: 1,
        perYear: 12,
        kind: 'expense' as const,
      },
      { label: 'Forfait mobile', amount: '32.00', cycle: 1, perYear: 12, kind: 'expense' as const },
      { label: 'Eau', amount: '150.00', cycle: 3, perYear: 4, kind: 'expense' as const },
    ],
  };
  const serving = (answer: unknown) =>
    get.mockImplementation((path: string) => {
      const m = /\/budget\/series\?months=(\d+)/.exec(path);
      if (path === '/accounts') return Promise.resolve(CHECKING);
      return Promise.resolve(m ? seriesOf(Number(m[1])) : answer);
    });

  it('brings every charge to a month and a year, and names the cycle that differs', async () => {
    serving(WITH_RECURRING);
    renderPage();
    await screen.findByText('Prêt immobilier');

    expect(screen.getByText('865,00 €')).toBeTruthy();
    expect(screen.getByText('10 380,00 €')).toBeTruthy();
    // 150 a quarter: 50 a month, 600 a year, and the charge itself on its own line.
    expect(screen.getByText('50,00 €')).toBeTruthy();
    expect(screen.getByText('600,00 €')).toBeTruthy();
    expect(screen.getByText(/tous les 3 mois/).textContent).toMatch(/^150,00\s€ tous les 3 mois$/);
    // The cycle most rows share is said once above them.
    expect(screen.getByText(/Toutes reviennent chaque mois, sauf mention contraire/)).toBeTruthy();
    expect(screen.getByText(/Calculé sur les trois dernières années/)).toBeTruthy();
    // The bar is named, and each row carries its share of the monthly total (947).
    expect(screen.getAllByText('Part du total').length).toBeGreaterThan(0);
    expect(screen.getByText('91 %')).toBeTruthy();
    expect(screen.getByText('947,00 €')).toBeTruthy();
  });

  it('names no cycle on a row when every row shares it', async () => {
    serving({
      ...WITH_RECURRING,
      recurring: WITH_RECURRING.recurring.map((r) => ({ ...r, cycle: 1, perYear: 12 })),
    });
    renderPage();
    await screen.findByText('Prêt immobilier');
    expect(screen.getByText(/Toutes reviennent chaque mois\./)).toBeTruthy();
    expect(screen.queryByText(/tous les \d+ mois/)).toBeNull();
  });

  it('counts the charges a year really makes, and says the price before a change', async () => {
    serving({
      ...BUDGET,
      recurring: [
        { label: 'Impôt', amount: '150.00', cycle: 1, perYear: 10, kind: 'expense' as const },
        {
          label: 'Vidéo',
          amount: '12.99',
          cycle: 1,
          perYear: 12,
          previous: '9.99',
          kind: 'expense' as const,
        },
      ],
    });
    renderPage();
    await screen.findByText('Impôt');
    // Ten instalments of 150: 1 500 a year, 125 a month, not 1 800 and 150.
    expect(screen.getByText('1 500,00 €')).toBeTruthy();
    expect(screen.getByText('125,00 €')).toBeTruthy();
    expect(screen.getByText(/fois par an/).textContent).toMatch(/^150,00\s€ 10 fois par an$/);
    expect(screen.getByText(/auparavant/).textContent).toMatch(/^9,99\s€ auparavant$/);
  });

  it('brings a weekly charge to fifty-two a year', async () => {
    serving({
      ...BUDGET,
      recurring: [
        {
          label: 'Prêt immobilier',
          amount: '865.00',
          cycle: 1,
          perYear: 12,
          kind: 'expense' as const,
        },
        { label: 'Panier', amount: '4.50', cycle: 0, perYear: 52, kind: 'expense' as const },
      ],
    });
    renderPage();
    await screen.findByText('Panier');
    expect(screen.getByText('234,00 €')).toBeTruthy();
    expect(screen.getByText('19,50 €')).toBeTruthy();
    expect(screen.getByText(/chaque semaine/).textContent).toMatch(/^4,50\s€ chaque semaine$/);
  });

  it('adds the rows up to the cent they are written in', async () => {
    const quarterly = { amount: '100.00', cycle: 3, perYear: 4, kind: 'expense' as const };
    serving({
      ...BUDGET,
      recurring: ['A', 'B', 'C'].map((label) => ({ label, ...quarterly })),
    });
    renderPage();
    await screen.findByText('A');
    expect(screen.getAllByText('33,33 €')).toHaveLength(3);
    expect(screen.getByText('99,99 €')).toBeTruthy();
    expect(screen.getByText('1 200,00 €')).toBeTruthy();
  });

  it('takes a row the reader says is not recurring out of the list and the total, with an undo', async () => {
    // The server keeps what it was last sent, and marks the rows it names.
    let stored = ['Ailleurs'];
    get.mockImplementation((path: string) => {
      const m = /\/budget\/series\?months=(\d+)/.exec(path);
      if (m) return Promise.resolve(seriesOf(Number(m[1])));
      if (path === '/accounts') return Promise.resolve(CHECKING);
      return Promise.resolve({
        ...WITH_RECURRING,
        recurring: WITH_RECURRING.recurring.map((r) => ({
          ...r,
          dismissed: stored.includes(r.label),
        })),
        dismissedRecurring: stored,
      });
    });
    patch.mockImplementation((_path: string, body?: unknown) => {
      stored = (body as { dismissedRecurring: string[] }).dismissedRecurring;
      return Promise.resolve(undefined);
    });
    renderPage();
    await screen.findByText('Forfait mobile');
    fireEvent.click(
      screen.getByRole('button', {
        name: "Ce n'est pas une dépense récurrente\u202f: Forfait mobile",
      }),
    );

    // 947 less the 32 of the line set aside, on the press.
    await screen.findByText('915,00 €');
    expect(screen.getByRole('status').textContent).toMatch(/Forfait mobile.+ne compte plus/);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Annuler' }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/auth/me/preferences', {
        dismissedRecurring: ['Ailleurs', 'Forfait mobile'],
      }),
    );

    // The place it went: folded, and it brings the row back.
    const gone = await screen.findByRole('button', { name: '1 ligne écartée' });
    expect(gone.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(gone);
    // A macrotask, so the first write has settled: a press while one is in flight is ignored.
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByRole('button', { name: 'Rétablir Forfait mobile' }));
    await waitFor(() =>
      expect(patch).toHaveBeenLastCalledWith('/auth/me/preferences', {
        dismissedRecurring: ['Ailleurs'],
      }),
    );
    expect(screen.getByText('947,00 €')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '1 ligne écartée' })).toBeNull();
  });

  it('says so when it found nothing', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Aucune dépense récurrente détectée.');
  });
});

/**
 * The trend axis, in the notation the reader chose.
 *
 * Every other monthly axis in the app goes through `useMonthTick`, which reads the date
 * format preference; this one built its own `Intl.DateTimeFormat` and so answered "janv.
 * 26" to a reader who had asked for ISO everywhere else.
 */
describe('Budget: the months of the trends block', () => {
  // jsdom lays nothing out, so recharts measures a box of zero and draws no axis at all:
  // the box is given for this file (src/test/rect.ts).
  stubElementRect(640, 288);
  afterEach(() => {
    localStorage.removeItem('badlen:pref:date');
  });

  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const DMY = /^\d{2}\/\d{2}\/\d{4}$/;
  // The month and the year are two tspans, so the separator survives as nothing at all.
  const SHORT_MONTH = /^[a-zéû.]+\s*\d{4}$/;

  /**
   * Every axis label the charts really painted, both axes at once: recharts keeps the
   * tick text in sibling groups rather than under `.recharts-xAxis`, and jsdom lays out
   * nothing, so there is no position to tell the two axes apart by. The amounts and the
   * percentages match none of the three date shapes above, which is enough.
   */
  async function drawnTicks(): Promise<string[]> {
    return waitFor(() => {
      const found = [...document.querySelectorAll('.recharts-cartesian-axis-tick-value')].map(
        (n) => n.textContent ?? '',
      );
      expect(found.length, 'nothing painted under the trend charts').toBeGreaterThan(0);
      return found;
    });
  }

  it("follows the reader's date format", async () => {
    localStorage.setItem('badlen:pref:date', '"iso"');
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    const drawn = await drawnTicks();
    expect(drawn.filter((l) => ISO.test(l)).length).toBeGreaterThan(0);
    expect(drawn.filter((l) => SHORT_MONTH.test(l))).toEqual([]);
  });

  it('keeps the short form when the reader asked for nothing', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    const drawn = await drawnTicks();
    expect(drawn.filter((l) => SHORT_MONTH.test(l)).length).toBeGreaterThan(0);
    expect(drawn.filter((l) => ISO.test(l) || DMY.test(l))).toEqual([]);
  });
});

describe('Budget: the cash-flow chart leaves room for its first column', () => {
  const nodes = (names: string[]) => names.map((name) => ({ name, kind: 'income' as const }));

  it('widens for the longest income label, and only for those', () => {
    const short = sankeyLeftMargin({
      nodes: nodes(['Salaire', 'Budget', 'Abonnements et téléphonie de la famille']),
      links: [
        { source: 0, target: 1, value: 2600 },
        { source: 1, target: 2, value: 72 },
      ],
    });
    const long = sankeyLeftMargin({
      nodes: nodes(['Salaire', 'Intérêts Crowdlending', 'Budget']),
      links: [
        { source: 0, target: 2, value: 2600 },
        { source: 1, target: 2, value: 37.8 },
      ],
    });
    // « Intérêts Crowdlending 37,8 € » ran 34px past the old fixed 120.
    expect(long).toBeGreaterThan(120 + 34);
    expect(short).toBeLessThan(long);
  });
});

/**
 * Audit finding: nothing on /budget drilled into a category. A top-level row and its node
 * lead to the ledger filtered like the overview's expenses ring, and a row opens onto its
 * sub-categories.
 */
describe('Budget: the breakdown leads to the operations', () => {
  const WITH_FOOD = {
    ...BUDGET,
    accounts: [{ id: 'a1', name: 'Compte courant', institution: null }],
    expensesByCategory: [
      {
        category: 'Alimentation',
        categoryId: 'cat-food',
        seedKey: null,
        amount: '600.00',
        children: [
          { category: 'Restaurants', categoryId: 'cat-resto', amount: '250.00' },
          { category: 'Courses', categoryId: 'cat-grocery', amount: '300.00' },
        ],
      },
      {
        category: 'Non catégorisé',
        categoryId: null,
        seedKey: null,
        amount: '100.00',
        children: [],
      },
    ],
  };

  const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href')!;
  const query = (h: string) => new URLSearchParams(h.slice(h.indexOf('?')));

  async function mountFood() {
    get.mockImplementation((path: string) =>
      /\/budget\/series/.test(path)
        ? Promise.resolve(seriesOf(6))
        : Promise.resolve(path === '/accounts' ? CHECKING : WITH_FOOD),
    );
    renderPage();
    await screen.findByText('Alimentation');
  }

  it('links a row to the ledger filtered on its spending slice, over the period shown', async () => {
    await mountFood();
    const q = query(href('Alimentation'));
    expect(href('Alimentation').startsWith(`${ACCOUNTS_OPERATIONS_PATH}?`)).toBe(true);
    expect([...q.values()]).toContain('cat-food');
    expect([...q.values()]).toContain('2026-07-01');
    expect([...q.values()]).toContain('2026-07-31');
  });

  it('asks for the uncategorised slice by its own key', async () => {
    await mountFood();
    expect([...query(href('Non catégorisé')).values()]).toContain('none');
  });

  it('opens a row onto its sub-categories, each leading to the ledger on that category', async () => {
    await mountFood();
    expect(screen.queryByRole('link', { name: 'Restaurants' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Sous-catégories de Alimentation' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect([...query(href('Restaurants')).values()]).toContain('cat-resto');
    // What sits on the category itself: 600 less 250 and 300.
    const own = screen.getByText(/Directement sur Alimentation/).closest('li')!;
    expect(own.textContent).toContain('50,00');
  });

  it('offers no fold on a row without sub-categories', async () => {
    await mountFood();
    expect(screen.queryByRole('button', { name: /Sous-catégories de Non catégorisé/ })).toBeNull();
  });
});

describe('Budget: the projection of the checking balance', () => {
  /* Approved plan: a 30, 60 or 90 day card, from the checking balance only, three figures and
     the dated lines. */
  it('starts from the checking balance and follows the horizon chips', async () => {
    const today = new Date();
    const inDays = (n: number) =>
      new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + n))
        .toISOString()
        .slice(0, 10);
    get.mockImplementation((path: string) =>
      path.startsWith('/budget?')
        ? Promise.resolve({
            ...BUDGET,
            upcoming: [
              { date: inDays(3), label: 'Loyer', amount: '-800.00', cycle: 1 },
              { date: inDays(45), label: 'Assurance', amount: '-100.00', cycle: 1 },
            ],
          })
        : route(path),
    );
    renderPage();

    expect(await screen.findByText('Les 30 prochains jours')).toBeTruthy();
    expect(screen.getByText('Loyer')).toBeTruthy();
    expect(screen.queryByText('Assurance')).toBeNull();
    // Only the checking account counts: 2 500, not 11 500.
    expect(screen.getAllByText(/2\s500,00/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '60 j' }));
    expect(await screen.findByText('Les 60 prochains jours')).toBeTruthy();
    expect(screen.getByText('Assurance')).toBeTruthy();
  });
});
