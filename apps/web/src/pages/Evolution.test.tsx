import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const { Evolution } = await import('./Evolution');
const i18n = (await import('../i18n')).default;

/**
 * The page draws eight years of net worth from stored points, and a point taken
 * while a source was down weighs its unpriced lines at zero: the curve dips, and
 * nothing on screen said the dip may never have happened. The API reads the
 * freshness each point recorded back out; this proves the page shows it.
 */
function payload(seriesGap: unknown, seriesAssumption: unknown = null) {
  return {
    rate: 5,
    categories: [{ key: 'investissement', label: 'Actions & Fonds' }],
    series: [
      { date: '2026-01-31', total: 1000, titres: 1000, liquidites: 0, dettes: 0 },
      { date: '2026-02-28', total: 400, titres: 400, liquidites: 0, dettes: 0 },
      { date: '2026-03-31', total: 1100, titres: 1100, liquidites: 0, dettes: 0 },
    ],
    drift: [],
    drawdown: { current: 0, max: -60, series: [] },
    milestones: [],
    seriesGap,
    seriesAssumption,
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Evolution />
    </QueryClientProvider>,
  );
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Evolution', () => {
  it('dit sous la courbe que le creux de fevrier peut ne pas avoir eu lieu', async () => {
    get.mockResolvedValue(
      payload({ incompletePoints: 1, firstDate: '2026-02-28', lastDate: '2026-02-28' }),
    );
    renderPage();
    // The loading state carries a role=status of its own, so wait for the card.
    await screen.findByText('Évolution du portefeuille');
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 point de cette courbe');
    // Date shown through the reader's own format preference, hence the short month.
    expect(note.textContent).toContain('28 févr. 2026');
  });

  it('ne dit rien quand tous les points releves etaient complets', async () => {
    get.mockResolvedValue(payload(null));
    renderPage();
    // The heading proves the page rendered before we conclude the note is absent.
    await screen.findByText('Évolution du portefeuille');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('dit que le debut de la courbe a ete reconstitue avec la quantite du jour', async () => {
    // The other thing the curve does not say: before the first stored point, the
    // past is rebuilt at the price of the day and, for want of a dated lot, at the
    // quantity held today. A line bought last month gives years of wealth.
    get.mockResolvedValue(
      payload(null, { assumedPoints: 2, firstDate: '2025-01-31', lastDate: '2025-02-28' }),
    );
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 points de cette courbe');
    expect(note.textContent).toContain('faute de lots datés');
    expect(note.textContent).toContain('31 janv. 2025');
  });

  it('dit les deux quand la courbe a les deux defauts', async () => {
    get.mockResolvedValue(
      payload(
        { incompletePoints: 1, firstDate: '2026-02-28', lastDate: '2026-02-28' },
        { assumedPoints: 1, firstDate: '2025-01-31', lastDate: '2025-01-31' },
      ),
    );
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    // Two different reservations about the same curve: one about a price that was
    // missing on a day, one about a quantity that was never held.
    const notes = screen.getAllByRole('status');
    expect(notes).toHaveLength(2);
    expect(notes[0]!.textContent).toContain('sans cours');
    expect(notes[1]!.textContent).toContain('quantité détenue aujourd');
  });

  it('le dit aussi en anglais', async () => {
    await i18n.changeLanguage('en');
    get.mockResolvedValue(
      payload(null, { assumedPoints: 1, firstDate: '2025-01-31', lastDate: '2025-01-31' }),
    );
    renderPage();
    await screen.findByText('Portfolio evolution');
    expect(screen.getByRole('status').textContent).toContain('the quantity held today');
    await i18n.changeLanguage('fr');
  });
});
