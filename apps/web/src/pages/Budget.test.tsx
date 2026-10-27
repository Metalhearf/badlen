import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { get } = await import('../test/doubles/api');

const { Budget, sankeyLeftMargin } = await import('./Budget');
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
  return Promise.resolve(BUDGET);
}

/** The same, but with the budget answer the API gives for a period over a month. */
function routeAveraged(path: string) {
  const m = /\/budget\/series\?months=(\d+)/.exec(path);
  if (m) return Promise.resolve(seriesOf(Number(m[1])));
  return Promise.resolve(AVERAGED);
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Budget />
    </QueryClientProvider>,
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
  fireEvent.click(screen.getByRole('button', { name: 'Période affichée' }));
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
    expect(await screen.findByText(/Les 6 derniers mois : en dessous/)).toBeTruthy();
    expect(requestedSpans()).toContain(6);

    // 1A is above the floor, so the block follows.
    pickPeriod('1 an');
    expect(await screen.findByText('Les 12 derniers mois, comme la période choisie.')).toBeTruthy();
    expect(requestedSpans()).toContain(12);

    // 3M is under the floor again, and lands back on the floor rather than on three.
    pickPeriod('3 mois');
    expect(await screen.findByText(/Les 6 derniers mois : en dessous/)).toBeTruthy();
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

    expect(await screen.findByText(/Les 24 derniers mois\. Une période sur mesure/)).toBeTruthy();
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
    expect(screen.getByText('210,66 € en dessous du dernier mois')).toBeTruthy();
    expect(screen.getByText('159,56 € au-dessus du dernier mois')).toBeTruthy();

    // The divisor and the rule for an unfinished month, both on screen.
    expect(screen.getByText(/la durée réelle de la période, 3,0 mois/)).toBeTruthy();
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
    expect(screen.queryByText(/dernier mois/)).toBeNull();
  });
});

/**
 * The recurring card is the one block on this page that does not follow the window
 * chips: the API reads a cadence over its own twelve months, because a one-month
 * period cannot hold one. So the card says so, and the figure beside a row is what
 * the month costs and how many months in a row it cost it.
 */
describe('Budget: the recurring expenses', () => {
  const WITH_RECURRING = {
    ...BUDGET,
    recurring: [
      { label: 'Prêt Immobilier', amount: '865.00', months: 12, kind: 'expense' as const },
      { label: 'Forfait Mobile', amount: '32.00', months: 5, kind: 'expense' as const },
    ],
  };

  it('names every recurring payment, its monthly amount and the number of months', async () => {
    get.mockImplementation((path: string) => {
      const m = /\/budget\/series\?months=(\d+)/.exec(path);
      return Promise.resolve(m ? seriesOf(Number(m[1])) : WITH_RECURRING);
    });
    renderPage();
    await screen.findByText('Prêt Immobilier');

    // A month and its year, the year read as twelve of that month.
    expect(screen.getByText('865,00 €')).toBeTruthy();
    expect(screen.getByText('10 380,00 €')).toBeTruthy();
    // The run most rows share is said once above them; only the row that differs repeats it.
    expect(screen.getByText(/Chacune revient depuis 12 mois, sauf mention/)).toBeTruthy();
    expect(screen.getAllByText(/mois de suite/)).toHaveLength(1);
    expect(screen.getByText('5 mois de suite')).toBeTruthy();
    // The window the card really read, stated rather than left to be guessed.
    expect(screen.getByText(/Lu sur 12 mois/)).toBeTruthy();
  });

  it('names no run on a row when every row shares it', async () => {
    const same = {
      ...WITH_RECURRING,
      recurring: WITH_RECURRING.recurring.map((r) => ({ ...r, months: 12 })),
    };
    get.mockImplementation((path: string) => {
      const m = /\/budget\/series\?months=(\d+)/.exec(path);
      return Promise.resolve(m ? seriesOf(Number(m[1])) : same);
    });
    renderPage();
    await screen.findByText('Prêt Immobilier');
    expect(screen.getByText(/Chacune revient depuis 12 mois\./)).toBeTruthy();
    expect(screen.queryByText(/mois de suite/)).toBeNull();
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
  // jsdom lays nothing out, so recharts' responsive container measures a box of zero
  // and draws no axis at all. Both halves are needed, and both are put back after: the
  // observer it builds on mount, and the size it reads before observing.
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const realRect = Element.prototype.getBoundingClientRect;
  beforeAll(() => {
    globalThis.ResizeObserver ??= ResizeObserverStub as never;
  });
  beforeEach(() => {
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
  afterEach(() => {
    Element.prototype.getBoundingClientRect = realRect;
    localStorage.removeItem('badlen:pref:date');
  });

  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  const DMY = /^\d{2}\/\d{2}\/\d{4}$/;
  // The month and the year are two tspans, so the separator survives as nothing at all.
  const SHORT_MONTH = /^[a-zéû.]+\s*\d{2}$/;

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
