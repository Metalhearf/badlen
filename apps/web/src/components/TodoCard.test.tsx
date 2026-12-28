import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();
const { get } = await import('../test/doubles/api');
const { TodoList, useTodoItems } = await import('./TodoCard');
const { InsightsGrid } = await import('./InsightsGrid');
const i18n = (await import('../i18n')).default;

beforeEach(() => i18n.changeLanguage('en'));
afterEach(cleanup);

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

function answer(over: {
  bankDays?: number;
  total?: number;
  recurring?: unknown[];
  goals?: unknown[];
  accounts?: unknown[];
}) {
  get.mockImplementation(async (path: string) => {
    if (path.startsWith('/accounts')) return over.accounts ?? [];
    if (path.startsWith('/goals')) return { cushion: null, goals: over.goals ?? [] };
    if (path.startsWith('/transactions')) return { rows: [], total: over.total ?? 0 };
    if (path.startsWith('/budget')) return { recurring: over.recurring ?? [] };
    if (path.startsWith('/bank-sync'))
      return {
        enabled: true,
        accounts: [
          { id: 'a', linked: true, reconnect: false, validUntil: inDays(over.bankDays ?? 5) },
        ],
      };
    return undefined;
  });
}

async function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Harness />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  });
  return view;
}

function Harness() {
  const items = useTodoItems();
  return items && <TodoList items={items} />;
}

describe('To-do list', () => {
  it('links each open item to where it is fixed', async () => {
    answer({
      total: 3,
      recurring: [{ previous: '9.99' }, { previous: '5.00', dismissed: true }, {}],
    });
    await renderCard();
    expect(
      screen.getByRole('link', { name: /3 transactions have no category/ }).getAttribute('href'),
    ).toBe('/operations?sans-categorie=1');
    expect(
      screen.getByRole('link', { name: /1 recurring expense changed price/ }).getAttribute('href'),
    ).toBe('/budget');
    expect(screen.getByRole('link', { name: /1 bank access is ending/ }).getAttribute('href')).toBe(
      '/reglages/synchronisations',
    );
  });

  it('draws nothing when nothing is open, bank access far from its end included', async () => {
    answer({ bankDays: 60 });
    const { container } = await renderCard();
    expect(screen.queryByText(/To do/)).toBeNull();
    expect(container.querySelector('a')).toBeNull();
  });

  // Asked by the captain: the to-do is the first tile of the key figures, in their style.
  it('is the first tile of the key figures grid', async () => {
    answer({ total: 3 });
    const base = get.getMockImplementation()!;
    get.mockImplementation(async (path: string) =>
      path.startsWith('/insights')
        ? {
            smicNetMonthly: 1400,
            cards: [{ id: 'x', title: 'Other', value: '1', detail: '', tone: 'neutral' }],
          }
        : path.startsWith('/profile')
          ? { risk: { score: 40, byClass: [] }, monthlyExpenses: 0, loanMonthly: 0, situation: {} }
          : base(path),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <InsightsGrid />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await act(async () => {
      for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    });
    const first = container.querySelector('p.uppercase');
    expect(first?.textContent).toBe('To do');
    expect(screen.getByRole('link', { name: /3 transactions have no category/ })).toBeTruthy();
  });
});
