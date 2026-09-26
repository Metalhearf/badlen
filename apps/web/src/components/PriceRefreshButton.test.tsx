import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const post = vi.fn();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

vi.mock('../lib/api', () => ({
  api: { get: vi.fn(), post: (path: string) => post(path), patch: vi.fn(), del: vi.fn() },
  ApiError: FakeApiError,
}));

const { PriceRefreshButton } = await import('./PriceRefreshButton');

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const expired: unknown[] = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters?: { queryKey?: unknown }) => {
    expired.push(filters?.queryKey);
    return Promise.resolve();
  });
  return {
    ...render(
      <QueryClientProvider client={client}>
        <PriceRefreshButton holdingId="hold-1" />
      </QueryClientProvider>,
    ),
    expired,
  };
}

const button = () => screen.getByRole('button');

/**
 * The button on the row, and the wait that follows it.
 *
 * What is asserted here is the reader's side of the decision: the wait is shown rather
 * than a click being swallowed, it counts down, and it ends. The server side of the same
 * wait is in `quote-refresh.service.test.ts`; this is the half a person sees.
 */
describe('PriceRefreshButton', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(() => {
    vi.useRealTimers();
    post.mockReset();
    cleanup();
  });

  it('refreshes the line without repeating what the line already says', async () => {
    post.mockResolvedValue({
      price: 512.4,
      priceDate: '2026-08-01',
      quoteCurrency: null,
      cooldownSeconds: 120,
    });
    wrap();

    await act(async () => {
      fireEvent.click(button());
    });

    expect(post).toHaveBeenCalledWith('/positions/hold-1/refresh');
    // Aucune phrase: la cellule d a cote va montrer le nouveau chiffre et perdre sa
    // marque d age, ce qui est deja toute la reponse.
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('expires the curve and the pill, and not only the line', async () => {
    post.mockResolvedValue({
      price: 110,
      priceDate: '2026-08-01',
      quoteCurrency: null,
      cooldownSeconds: 120,
    });
    const { expired } = wrap();

    await act(async () => {
      fireEvent.click(button());
    });

    // Le cours ecrit a deplace le patrimoine et l API a repris un point dessus: l entete,
    // le graphe et la pastille sont aussi perimes que la rangee. Seule la rangee l etait,
    // et le lecteur restait devant une courbe finissant sur le cours qu il venait de
    // remplacer.
    expect(expired).toContainEqual(['dashboard']);
    expect(expired).toContainEqual(['accounts']);
    expect(expired).toContainEqual(['positions']);
  });

  it('expires nothing when the click is refused', async () => {
    post.mockRejectedValue(new FakeApiError(429, 'Trop tot', { retryAfterSeconds: 90 }));
    const { expired } = wrap();

    await act(async () => {
      fireEvent.click(button());
    });

    expect(expired).toEqual([]);
  });

  it('shows the time left instead of swallowing the next click', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    post.mockResolvedValue({
      price: 512.4,
      priceDate: '2026-08-01',
      quoteCurrency: null,
      cooldownSeconds: 120,
    });
    wrap();

    await act(async () => {
      fireEvent.click(button());
    });

    // Le bouton est desactive, et il porte le nombre de secondes qui restent.
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(button().getAttribute('aria-label')).toContain('120 secondes');
    expect(button().textContent).toContain('120');

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(button().getAttribute('aria-label')).toContain('60 secondes');
    // Un clic pendant l attente ne part pas: rien de plus n a ete demande a la source.
    fireEvent.click(button());
    expect(post).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect((button() as HTMLButtonElement).disabled).toBe(false);
    expect(button().getAttribute('aria-label')).toBe('Rafraîchir ce cours');
  });

  it("shows the server's sentence and picks the countdown back up where it was", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    post.mockRejectedValue(
      new FakeApiError(429, "Ce cours vient d'être rafraîchi. Réessayez dans 2 minutes.", {
        retryAfterSeconds: 47,
      }),
    );
    wrap();

    await act(async () => {
      fireEvent.click(button());
    });

    // Le navigateur avait oublie l attente (page rechargee); le serveur, non.
    expect(screen.getByRole('status').textContent).toContain('Réessayez dans 2 minutes');
    // Et les secondes que porte le refus relancent le decompte, plutot que de laisser
    // le lecteur recliquer pour savoir ou il en est.
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(button().getAttribute('aria-label')).toContain('47 secondes');
  });

  it('does not claim the line was revalued when the price came in another currency', async () => {
    post.mockResolvedValue({
      price: 480,
      priceDate: '2026-07-20',
      quoteCurrency: 'USD',
      cooldownSeconds: 120,
    });
    wrap();

    await act(async () => {
      fireEvent.click(button());
    });

    const status = screen.getByRole('status').textContent!;
    expect(status).toContain('USD');
    expect(status).toContain('aucun total ne le lit');
  });
});
