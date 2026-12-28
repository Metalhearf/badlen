import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();
const { get } = await import('../test/doubles/api');
const { TodoCard } = await import('./TodoCard');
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
        <TodoCard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  });
  return view;
}

describe('TodoCard', () => {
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
});
