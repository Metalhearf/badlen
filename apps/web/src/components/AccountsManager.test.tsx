import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
const i18n = (await import('../i18n')).default;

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

/**
 * The accounts table is the fourth place where a total is read, after net worth,
 * positions and fees, and it was the one left without the freshness marker: a
 * line the sources could not price weighs zero in its account's value, so the
 * figure reads as complete when it is not, and the sum in the header reads as
 * today's when part of it is months old.
 */
describe('La fraicheur des cours sur lesquels reposent les valeurs de comptes', () => {
  const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);

  function account(over: Record<string, unknown>) {
    return {
      id: 'acc-1',
      name: 'Mon CTO',
      type: 'cto',
      institution: null,
      assetClass: 'equity',
      valueEur: '1000',
      gainAbs: null,
      gainPct: null,
      costBasis: null,
      archived: false,
      openedAt: null,
      realEstateKind: null,
      areaSqm: null,
      address: null,
      builtYear: null,
      priceAsOf: day(0),
      unpricedHoldings: 0,
      pricedHoldings: 2,
      ...over,
    };
  }

  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });

  it('ne marque rien quand tout est cote et frais', async () => {
    get.mockResolvedValue([account({}), account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' })]);
    renderManager();

    expect(await screen.findByText('Mon CTO')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryAllByText(/Valeur incomplète/)).toHaveLength(0);
    expect(screen.queryAllByText(/^Cours du /)).toHaveLength(0);
  });

  it('dit sous le total combien de lignes ne sont pas comptees dedans', async () => {
    get.mockResolvedValue([
      account({ unpricedHoldings: 2, pricedHoldings: 1 }),
      account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' }),
    ]);
    renderManager();

    const note = await screen.findByRole('status');
    expect(note.textContent).toContain('2 lignes sans cours connu');
    expect(note.textContent).toContain('ne sont pas comptées dans ce total');
  });

  it('marque la valeur du compte incomplet, et lui seul', async () => {
    get.mockResolvedValue([
      account({ unpricedHoldings: 2, pricedHoldings: 1 }),
      account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' }),
    ]);
    renderManager();

    await screen.findByText('Mon CTO');
    // Two marks: the account's own value, and the category subtotal above it,
    // which is a total of the same incomplete figure. The other category, whose
    // lines are all priced, carries none.
    const marks = screen.getAllByText('Valeur incomplète : 2 lignes sans cours connu.');
    expect(marks).toHaveLength(2);
    expect(
      marks.every(
        (m) => m.parentElement!.querySelector('[aria-hidden="true"]')!.textContent === '*',
      ),
    ).toBe(true);
  });

  it('date la valeur d un compte dont le cours ne bouge plus', async () => {
    get.mockResolvedValue([
      account({ priceAsOf: day(40) }),
      account({ id: 'acc-2', name: 'Mon PEA', type: 'pea' }),
    ]);
    renderManager();

    await screen.findByText('Mon CTO');
    expect(screen.getAllByText(/^Cours du /).length).toBeGreaterThan(0);
    // The oldest date wins for the whole table, not the newest of the two.
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('40 jours');
  });

  it('compte les comptes archives dans le marqueur comme dans le total', async () => {
    // The header figure sums archived accounts too, so hiding their missing lines
    // from the note would describe a total the page does not show.
    get.mockResolvedValue([
      account({}),
      account({ id: 'acc-2', name: 'Vieux PEA', type: 'pea', archived: true, unpricedHoldings: 1 }),
    ]);
    renderManager();

    await screen.findByText('Mon CTO');
    expect(screen.queryByText('Vieux PEA')).toBeNull();
    expect((await screen.findByRole('status')).textContent).toContain('1 ligne sans cours connu');
  });
});
