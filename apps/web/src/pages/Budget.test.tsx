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
