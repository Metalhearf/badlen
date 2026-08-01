import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn();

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
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

const { Categories } = await import('./Categories');
const i18n = (await import('../i18n')).default;

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Categories />
    </QueryClientProvider>,
  );
}

async function click(name: RegExp) {
  const button = await screen.findByRole('button', { name });
  await act(async () => {
    button.click();
  });
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * This page answers with one banner, for its six mutations alike, and that banner was a
 * bare `div`: the refusal that says a category already bears that name reached the eye
 * and nothing else. A refusal now speaks as `alert`, a success as `status`.
 */
describe('la banniere de la page Categories', () => {
  const categories = [
    { id: 'c1', name: 'Transport', parentId: null },
    { id: 'c2', name: 'Loisirs', parentId: null },
  ];

  /** The three queries the page opens, in whatever order it opens them. */
  function answerQueries() {
    get.mockImplementation((path: string) => {
      if (path.startsWith('/categories/summary')) return Promise.resolve([]);
      if (path === '/categories/rules') return Promise.resolve([]);
      if (path === '/categories') return Promise.resolve(categories);
      return Promise.resolve([]);
    });
  }

  async function rename(to: string) {
    answerQueries();
    renderPage();
    await act(async () => {
      await Promise.resolve();
    });
    await click(/^Loisirs$/);
    const input = screen.getByLabelText(/nouveau nom/i) as HTMLInputElement;
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(input, { target: { value: to } });
    await click(/^renommer$/i);
  }

  it('crie le refus du serveur, plutot que de le montrer en silence', async () => {
    patch.mockRejectedValue(
      new FakeApiError(409, 'Une catégorie porte déjà ce nom au même niveau'),
    );
    await rename('transport');

    const banner = await screen.findByRole('alert');
    expect(banner.textContent).toContain('porte déjà ce nom');
  });

  it('annonce poliment ce qui a reussi', async () => {
    patch.mockResolvedValue({ id: 'c2', name: 'Sorties', parentId: null });
    await rename('Sorties');

    const banner = await screen.findByRole('status');
    expect(banner.textContent).toContain('renommée');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
