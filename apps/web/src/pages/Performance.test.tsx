import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

const { Performance } = await import('./Performance');
const i18n = (await import('../i18n')).default;

/**
 * Every money-in figure on this page is walked from dated buy/sell lots, and nothing
 * in the product writes one. Read as zero invested, a hand-typed portfolio of
 * 47 000 EUR announced 47 000 EUR of unrealized gain, a volatility of 0.0 % and an
 * annual table where every euro deposited was booked as a market gain.
 */
const COVERED = {
  summary: {
    totalValue: 47000,
    investedValue: 47000,
    contributionsNet: 40000,
    unrealizedGain: 7000,
    unrealizedGainPct: 17.5,
    tri: 8.1,
    ttwr: 7.4,
    volatility: 12.2,
    sharpe: 0.5,
    feesTotal: 120,
  },
  lotCoverage: { investedLines: 2, linesWithLots: 2, linesWithoutLots: 0 },
  monthly: [{ year: 2026, values: Array<number | null>(12).fill(null), annual: 7.4 }],
  monthlyNet: [],
  annual: [{ year: 2026, start: 40000, end: 47000, perfPct: 17.5, gainEur: 7000, apports: 0 }],
  drawdownPerf: { current: 0, max: -5, series: [] },
  benchmark: null,
  note: 'Estimation simplifiée.',
  seriesGap: null,
  seriesAssumption: null,
};

const UNCOVERED = {
  ...COVERED,
  summary: {
    ...COVERED.summary,
    contributionsNet: null,
    unrealizedGain: null,
    unrealizedGainPct: null,
    tri: null,
    ttwr: null,
    volatility: null,
    sharpe: null,
  },
  lotCoverage: { investedLines: 2, linesWithLots: 0, linesWithoutLots: 2 },
  annual: [{ year: 2026, start: 40000, end: 47000, perfPct: null, gainEur: null, apports: null }],
};

/**
 * The whole text of one tile of the investments card, found by its label. Scoped to
 * that card because the page repeats amounts further down. The heatmap chips no longer
 * collide with these labels: each one now names its scope and its unit.
 */
function tile(label: string): string {
  // The heading sits in the header row of the card; the tiles are its sibling.
  const card = screen.getByText('Performance des investissements').closest('div')!.parentElement!;
  const heading = within(card).getByText(label);
  return (heading.closest('div')?.textContent ?? '').replace(/\s/g, ' ');
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Performance />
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

describe('Performance', () => {
  it('montre ses chiffres quand les lots couvrent chaque ligne investie', async () => {
    get.mockResolvedValue(COVERED);
    renderPage();
    await screen.findByText('Performance des investissements');

    expect(tile('Investi')).toContain('40 000,00 €');
    expect(tile('Plus-value latente')).toContain('7 000,00 €');
    expect(tile('Volatilité')).toContain('12,2 %');
    expect(screen.queryByText(/lot daté/)).toBeNull();
  });

  it('laisse les chiffres vides et dit pourquoi quand aucun lot ne couvre les lignes', async () => {
    get.mockResolvedValue(UNCOVERED);
    renderPage();
    await screen.findByText('Performance des investissements');

    // The value is measured and stays; the money in and everything chained from it
    // reads a dash rather than a confident figure.
    expect(tile('Valeur investie')).toContain('47 000,00 €');
    expect(tile('Investi')).toContain('—');
    expect(tile('Plus-value latente')).toContain('—');
    expect(tile('Volatilité')).toContain('—');
    expect(tile('TRI')).toContain('—');
    expect(tile('Sharpe')).toContain('—');

    const note = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(note).toContain('2 de vos 2 lignes investies ne portent aucun lot daté');
  });

  it('dit sous le calendrier en euros que le passe a ete reconstitue', async () => {
    // The euro heatmap is the one figure of this page drawn over the whole stored
    // history, rebuilt part included: the return figures above are already withheld
    // when the lots are missing, this one is not. It is also the default mode.
    get.mockResolvedValue({
      ...UNCOVERED,
      monthlyNet: [{ year: 2019, values: Array<number | null>(12).fill(120), annual: 1440 }],
      seriesAssumption: { assumedPoints: 12, firstDate: '2019-01-31', lastDate: '2019-12-31' },
    });
    renderPage();
    await screen.findByText('Performance des investissements');
    const notes = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(notes).toContain('12 points de cette courbe');
    expect(notes).toContain('quantités détenues aujourd');

    // And nothing under the percentage mode, whose values are the chained returns:
    // those are withheld altogether when the lots do not cover the invested lines,
    // so a caveat there would qualify a figure that is not shown.
    fireEvent.click(screen.getByRole('button', { name: 'Portefeuille investi (%)' }));
    expect(
      screen
        .getAllByRole('status')
        .map((n) => n.textContent ?? '')
        .join(' '),
    ).not.toContain('points de cette courbe');
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    get.mockResolvedValue(UNCOVERED);
    renderPage();
    await screen.findByText('Investment performance');
    const note = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(note).toContain('2 of your 2 invested lines carry no dated buy or sell lot');
    await i18n.changeLanguage('fr');
  });

  /**
   * The two chips of the monthly calendar swap the scope, the unit and the method at
   * once. Read as one selector over one dataset, the reader asks why one grid starts in
   * 2010 and the other does not, which is what the person who wrote the page did. The
   * scope belongs on the chip, not only in the note read afterwards.
   */
  it('nomme sur chaque chip le perimetre et l unite du calendrier', async () => {
    get.mockResolvedValue({
      ...COVERED,
      monthlyNet: [{ year: 2019, values: Array<number | null>(12).fill(120), annual: 1440 }],
    });
    renderPage();
    await screen.findByText('Performances mensuelles');

    const scope = screen.getByRole('group', { name: 'Périmètre du calendrier' });
    expect(within(scope).getByRole('button', { name: 'Tout le patrimoine (€)' })).toBeTruthy();
    expect(within(scope).getByRole('button', { name: 'Portefeuille investi (%)' })).toBeTruthy();
    // Neither chip is a bare noun any more, so neither can read as a unit switch over
    // the same data.
    expect(within(scope).queryByRole('button', { name: 'Patrimoine' })).toBeNull();
    expect(within(scope).queryByRole('button', { name: 'Investi' })).toBeNull();

    // The note the chips point at stays, and the invested one now says where its grid
    // starts, which is the question the labels alone could not answer.
    fireEvent.click(within(scope).getByRole('button', { name: 'Portefeuille investi (%)' }));
    expect(screen.getByText(/La grille commence au premier mois investi/)).toBeTruthy();
  });
});
