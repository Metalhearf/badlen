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
    // No sentence: the cell beside it will show the new figure and lose its age mark,
    // which is the whole of the answer already.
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

    // The written price moved the wealth and the API took a fresh point on it, so the
    // header, the chart and the pill are as stale as the row. With only the row expired,
    // the reader is left in front of a curve ending on the price they have just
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

    // The button is disabled, and it carries the number of seconds left.
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(button().getAttribute('aria-label')).toContain('120 secondes');
    expect(button().textContent).toContain('120');

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(button().getAttribute('aria-label')).toContain('60 secondes');
    // A click during the wait does not go out: nothing more was asked of the source.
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

    // The browser had forgotten the wait (the page was reloaded); the server had not.
    expect(screen.getByRole('status').textContent).toContain('Réessayez dans 2 minutes');
    // And the seconds the refusal carries restart the countdown, rather than leaving the
    // reader to click again to find out where they stand.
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
