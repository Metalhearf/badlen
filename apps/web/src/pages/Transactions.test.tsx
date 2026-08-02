import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { TRANSACTIONS_PAGE_SIZE } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: vi.fn(),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

const { Transactions } = await import('./Transactions');
const i18n = (await import('../i18n')).default;

/** `n` operations, dated backwards from a fixed day so nothing here reads a clock. */
function rows(n: number) {
  return Array.from({ length: n }, (_, i) => ({
    id: `t${i}`,
    date: `2026-07-${String((i % 28) + 1).padStart(2, '0')}`,
    amount: '-12.00',
    currency: 'EUR',
    label: `Opération ${i}`,
    type: null,
    fee: null,
    tax: null,
    accountId: 'a1',
    accountName: 'Compte courant',
    categoryId: null,
    categoryName: null,
  }));
}

function answer(txs: ReturnType<typeof rows>) {
  get.mockImplementation((path: string) => {
    if (path === '/categories') return Promise.resolve([]);
    if (path === '/accounts') return Promise.resolve([]);
    if (path.startsWith('/transactions')) return Promise.resolve(txs);
    return Promise.resolve([]);
  });
}

async function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <Transactions />
    </QueryClientProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  return view;
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * The count beside the title used to be `{txs.length}` and nothing else, which is the
 * size of what one request brought back. On an account holding more operations than a
 * request carries, that number was the cap, printed as if it were the total: 200 shown to
 * a reader who owned 5304, with nothing on screen saying the two were different numbers.
 *
 * These tests hold the two halves of the repair apart, because they fail for different
 * reasons: the count has to name what it counts, and a slice sitting exactly on the cap
 * has to say so.
 */
describe('le compte des operations chargees', () => {
  it('nomme ce qu il compte, plutot que de poser un nombre nu', async () => {
    answer(rows(3));
    await renderPage();

    expect(await screen.findByText('3 chargées')).toBeTruthy();
  });

  it('ne previent de rien quand la liste tient sous le plafond', async () => {
    answer(rows(TRANSACTIONS_PAGE_SIZE - 1));
    await renderPage();

    expect(screen.queryByText(/les plus récentes sont chargées/)).toBeNull();
  });

  it('dit que la liste est tronquee quand elle revient pleine', async () => {
    answer(rows(TRANSACTIONS_PAGE_SIZE));
    await renderPage();

    const note = await screen.findByText(/les plus récentes sont chargées/);
    expect(note.textContent).toContain(String(TRANSACTIONS_PAGE_SIZE));
  });
});
