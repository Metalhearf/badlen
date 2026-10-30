import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import type { SeriesGap } from '../lib/provenance';

installLocalStorage();

const { post, ApiError } = await import('../test/doubles/api');

let isDemo = false;
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo } }));

const { HistoryBackfill } = await import('./HistoryBackfill');

const GAP: SeriesGap = { incompletePoints: 12, firstDate: '2017-06-15', lastDate: '2025-07-22' };

const wrap = (gap: SeriesGap | null, client: QueryClient) => (
  <QueryClientProvider client={client}>
    <HistoryBackfill gap={gap} />
  </QueryClientProvider>
);

async function mount(gap: SeriesGap | null = GAP) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(wrap(gap, client));
  });
  return { ...view, client };
}

/** The click, plus the tick react-query needs to settle the mutation. */
async function run() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button'));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  isDemo = false;
});

/**
 * The reader's way back into a mechanism that has been running without them.
 *
 * The nightly backfill reaches back before it takes the day's point, so a curve still
 * carrying marks is one that run has been failing to repair, every night, and nothing on
 * any screen named it. What is pinned here is the half that makes the button worth
 * having: it never claims more than it did. A run that rebuilt points and still could not
 * price a line says which line and over which days, and it says it out of `unpriced`,
 * which is the field that is filled when `unavailable` is empty: a source answering
 * promptly with a history too short leaves every mark in place and reports no outage at
 * all.
 */
describe('HistoryBackfill', () => {
  it('says nothing at all when no drawn point is marked', async () => {
    const { container } = await mount(null);
    expect(container.firstChild).toBeNull();
  });

  it('names the line a successful run still could not price', async () => {
    post.mockResolvedValue({
      points: 3419,
      unavailable: [],
      unpriced: [{ asset: 'Gnosis', points: 2944, from: '2017-07-01', to: '2025-07-22' }],
    });
    await mount();
    await run();
    expect(post).toHaveBeenCalledWith('/snapshots/backfill');
    expect(screen.getByText(/3419 points d'historique recalculés/)).toBeTruthy();
    const line = screen.getByText(/Gnosis/);
    expect(line.textContent).toContain('2944 points restent sous-évalués');
    expect(line.textContent).toContain('2017');
    expect(line.textContent).toContain('2025');
  });

  it('names a source that did not answer, and the line it left unpriced', async () => {
    post.mockResolvedValue({
      points: 10,
      unavailable: [{ source: 'CoinGecko', reason: 'status' }],
      unpriced: [{ asset: 'Bitcoin', points: 1, from: '2017-06-15', to: '2017-06-15' }],
    });
    await mount();
    await run();
    expect(screen.getByText(/CoinGecko a refusé la demande/)).toBeTruthy();
    expect(screen.getByText(/Bitcoin/).textContent).toContain('ce point reste sous-évalué');
  });

  it('keeps its answer on screen once the marks it repaired are gone', async () => {
    // The whole point of the button: the curve drops its marks, so the note that counted
    // them goes, and a reader watching the button vanish with it learnt nothing.
    post.mockResolvedValue({ points: 3419, unavailable: [], unpriced: [] });
    const { rerender, client } = await mount();
    await run();
    await act(async () => {
      rerender(wrap(null, client));
    });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/3419 points d'historique recalculés/)).toBeTruthy();
  });

  it('reports a refusal rather than a repair', async () => {
    post.mockRejectedValue(new ApiError(403, 'Compte de démonstration : lecture seule.'));
    await mount();
    await run();
    expect(screen.getByText(/lecture seule/)).toBeTruthy();
    expect(screen.queryByText(/recalculés/)).toBeNull();
  });

  it('veils the button for the demonstration account, which the API refuses', async () => {
    isDemo = true;
    await mount();
    expect(
      screen.getByRole('button', { name: i18n.t('wealth:freshness.backfill') }).closest('[inert]'),
    ).toBeTruthy();
  });
});
