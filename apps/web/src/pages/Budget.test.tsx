import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const { Budget } = await import('./Budget');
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

function chip(label: string) {
  return screen.getByRole('button', { name: label });
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Budget : le bloc Tendances suit le selecteur de periode', () => {
  it('nomme la periode affichee et la fait suivre le chip au dela du plancher', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    // The default chip is 1M, which is below the floor: six months are drawn and the
    // sentence says why, so pressing 1M and seeing nothing move is explained.
    expect(await screen.findByText(/Les 6 derniers mois : en dessous/)).toBeTruthy();
    expect(requestedSpans()).toContain(6);

    // 1A is above the floor, so the block follows.
    fireEvent.click(chip('1A'));
    expect(await screen.findByText('Les 12 derniers mois, comme la période choisie.')).toBeTruthy();
    expect(requestedSpans()).toContain(12);

    // 3M is under the floor again, and lands back on the floor rather than on three.
    fireEvent.click(chip('3M'));
    expect(await screen.findByText(/Les 6 derniers mois : en dessous/)).toBeTruthy();
    expect(requestedSpans()).not.toContain(3);
  });

  it('garde deux ans sur une periode sur mesure et le dit', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Tendances');

    // A custom range says nothing about how many months to trend over, so the block
    // keeps the span it always had. The main query waits for both bounds; the trend
    // one does not depend on them and answers straight away.
    fireEvent.click(chip('Perso'));
    expect(await screen.findByText(/Les 24 derniers mois\. Une période sur mesure/)).toBeTruthy();
    expect(requestedSpans()).toContain(24);
  });
});

describe('Budget : la lecture mensuelle a cote du total', () => {
  it('affiche la moyenne, son ecart au dernier mois et la regle de calcul', async () => {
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
    expect(screen.getByText(/la durée réelle de la période, soit 3,0 mois/)).toBeTruthy();
    expect(screen.getByText(/que pour les jours écoulés/)).toBeTruthy();
  });

  it('ne montre rien du tout quand la periode ne depasse pas le mois', async () => {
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
describe('Budget : les depenses recurrentes', () => {
  const WITH_RECURRING = {
    ...BUDGET,
    recurring: [
      { label: 'Prêt Immobilier', amount: '865.00', months: 12, kind: 'expense' as const },
      { label: 'Forfait Mobile', amount: '32.00', months: 5, kind: 'expense' as const },
    ],
  };

  it('nomme chaque prelevement, son montant mensuel et le nombre de mois', async () => {
    get.mockImplementation((path: string) => {
      const m = /\/budget\/series\?months=(\d+)/.exec(path);
      return Promise.resolve(m ? seriesOf(Number(m[1])) : WITH_RECURRING);
    });
    renderPage();
    await screen.findByText('Prêt Immobilier');

    expect(screen.getByText('865,00 € · 12 mois de suite')).toBeTruthy();
    expect(screen.getByText('32,00 € · 5 mois de suite')).toBeTruthy();
    // The window the card really read, stated rather than left to be guessed.
    expect(screen.getByText(/12 derniers mois/)).toBeTruthy();
  });

  it('le dit quand il n a rien trouve', async () => {
    get.mockImplementation(route);
    renderPage();
    await screen.findByText('Aucune dépense récurrente détectée.');
  });
});
