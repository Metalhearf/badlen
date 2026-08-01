import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();
const post = vi.fn();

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
    post: (path: string) => post(path),
    patch: vi.fn(),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

const { AccountsManager } = await import('./AccountsManager');

function renderManager() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AccountsManager />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * A refresh that failed because Yahoo, CoinGecko or OpenFIGI is down answers 503
 * with a sentence naming the source. That sentence used to go nowhere: the
 * mutation had no error handler, so the button stopped spinning and the page
 * looked exactly as it does when everything worked. On a page of totals, silence
 * reads as confirmation.
 */
describe('Rafraichir un compte quand la source est tombee', () => {
  it('affiche ce que l API a repondu au lieu de ne rien dire', async () => {
    get.mockResolvedValue([
      {
        id: 'acc-1',
        name: 'Portefeuille BTC',
        type: 'crypto_wallet',
        institution: null,
        valueEur: '1000',
        gainAbs: null,
        gainPct: null,
        archived: false,
      },
    ]);
    post.mockRejectedValue(
      new FakeApiError(
        503,
        "CoinGecko est injoignable pour l'instant. Aucune valeur n'a été inventée: réessayez plus tard.",
      ),
    );

    renderManager();
    const sync = await screen.findByRole('button', { name: /synchroniser|sync/i });
    await act(async () => {
      sync.click();
    });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('CoinGecko');
  });
});
