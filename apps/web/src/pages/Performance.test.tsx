import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { GHOST_DELAY_MS } from '../components/ghost/GhostPage';
import { installLocalStorage } from '../test/localStorage';
import { amountsOnScreen } from '../test/text';

installLocalStorage();

// The preference write, which the store fires without awaiting it: the reader's choice is
// stored server side, so this is the assertion that it leaves the browser at all.
const { get, patch } = await import('../test/doubles/api');

beforeEach(() => {
  patch.mockResolvedValue({});
});

const { Performance } = await import('./Performance');
const { PrivacyProvider } = await import('../lib/privacy');
const prefs = await import('../lib/preferences');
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
    contributionsSource: 'lots' as const,
    unrealizedGain: 7000,
    unrealizedGainPct: 17.5,
    tri: 8.1,
    ttwr: 7.4,
    volatility: 12.2,
    sharpe: 0.5,
    riskFreePct: 2,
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

/**
 * A book the money-in cannot be read off at all: no dated lot, and at least one line whose
 * amount was never typed either, so the sum would come back short by that line's whole
 * cost. Every figure that needs to know what went in reads a dash.
 */
const UNCOVERED = {
  ...COVERED,
  summary: {
    ...COVERED.summary,
    contributionsNet: null,
    contributionsSource: null,
    unrealizedGain: null,
    unrealizedGainPct: null,
    tri: null,
    ttwr: null,
    volatility: null,
    sharpe: null,
    riskFreePct: 2,
  },
  lotCoverage: { investedLines: 2, linesWithLots: 0, linesWithoutLots: 2 },
  annual: [{ year: 2026, start: 40000, end: 47000, perfPct: null, gainEur: null, apports: null }],
};

/**
 * The card the decision produces: no dated lot anywhere, but every line states what it
 * cost, so the money-in and the gain are exact off those amounts while the four rates over
 * time stay blank. Two provenances on one card, which is why it has to say so.
 */
const FROM_COST_BASIS = {
  ...UNCOVERED,
  summary: {
    ...UNCOVERED.summary,
    contributionsNet: 40000,
    contributionsSource: 'costBasis' as const,
    unrealizedGain: 7000,
    unrealizedGainPct: 17.5,
  },
};

/**
 * An index comparison, so the card that carries it renders. Two points is enough: nothing
 * here reads the curve, only where the card sits and what it shares its row with.
 *
 * `proxy` and `proxyTicker` are the tracker whose closes the server really read, which the
 * card has to say rather than print an index name over a fund's curve.
 */
const BENCHMARK = {
  key: 'world' as const,
  label: 'MSCI World',
  proxy: 'Mappemonde Actions Swap UCITS ETF EUR Acc',
  proxyTicker: 'CW8.PA',
  baseMonth: '2025-01',
  series: [
    { date: '2025-01-31', index: 100, portfolio: 100 },
    { date: '2026-01-31', index: 112, portfolio: 108 },
  ],
  indexReturnPct: 12,
  portfolioReturnPct: 8,
};

/**
 * The first card of the page. Named in either language, so it can be found in the
 * English pass as well. The heading sits in the header row of the card, and the tiles
 * are that row's sibling.
 */
function investmentsCard(): HTMLElement {
  const heading =
    screen.queryByText('Performance des investissements') ??
    screen.getByText('Investment performance');
  return heading.closest('div')!.parentElement!;
}

/**
 * The whole text of one tile of the investments card, found by its label. Scoped to
 * that card because the page repeats amounts further down. The heatmap chips do not
 * collide with these labels: each one names its scope and its unit.
 */
function tile(label: string): string {
  const heading = within(investmentsCard()).getByText(label);
  return (heading.closest('div')?.textContent ?? '').replace(/\s/g, ' ');
}

/** The visible block headings, in the order the page lays them out. */
function blockOrder(): string[] {
  return screen.getAllByRole('heading', { level: 2 }).map((h) => (h.textContent ?? '').trim());
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Inside a router, because the one branch this page owns outright, the empty state,
  // offers a way out and a `Link` with no router above it takes the whole render down.
  return render(
    <PrivacyProvider>
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <Performance />
        </QueryClientProvider>
      </MemoryRouter>
    </PrivacyProvider>,
  );
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  // The preference store is a module-level one, so a choice made in one case would still
  // be the reader's choice in the next.
  prefs.clearPreferences();
});

describe('Performance', () => {
  it('shows its figures when the lots cover every invested line', async () => {
    get.mockResolvedValue(COVERED);
    renderPage();
    await screen.findByText('Performance des investissements');

    expect(tile('Investi')).toContain('40 000,00 €');
    expect(tile('Plus-value latente des enveloppes')).toContain('7 000,00 €');
    expect(tile('Volatilité')).toContain('12,2 %');
    expect(screen.queryByText(/lot daté/)).toBeNull();
  });

  /**
   * The skeleton is this page itself, mounted a second time against the sample in
   * `fixtures/performance.json`. A field new in the answer and absent from that sample is
   * therefore not a blank: the tile that formats it reads `undefined` and the formatter
   * throws, so on a wait longer than the delay the whole page disappears with no error
   * boundary to catch it.
   */
  it('draws its skeleton against the sample answer while the real one is late', async () => {
    get.mockReturnValue(new Promise(() => {}));
    renderPage();
    // The delay, then the frame the subtree mounted when it closes asks for.
    await act(async () => {
      await new Promise((r) => setTimeout(r, GHOST_DELAY_MS + 60));
    });
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    });

    const ghost = document.querySelector('.ghost');
    expect(ghost).toBeTruthy();
    // The sample carries the risk-free rate, so the Sharpe tooltip names it rather than
    // bringing the page down.
    const labels = [...ghost!.querySelectorAll('[aria-label]')].map(
      (n) => n.getAttribute('aria-label') ?? '',
    );
    expect(labels.some((l) => l.includes('Taux sans risque retenu\u202f: 2\u202f% par an'))).toBe(
      true,
    );
  });

  /**
   * The Sharpe tooltip spelled the risk-free rate out in both locale files, beside a
   * computation reading its own constant: the day the rate moves, the tile goes on naming
   * the old one, on a figure whose whole point is to say what the performance is measured
   * against. The answer carries the rate actually used.
   */
  it('names the risk-free rate actually used, and not a copy of it', async () => {
    get.mockResolvedValue({
      ...COVERED,
      summary: { ...COVERED.summary, riskFreePct: 3.5 },
    });
    renderPage();
    await screen.findByText('Performance des investissements');

    const info = within(investmentsCard())
      .getAllByRole('img')
      .map((n) => n.getAttribute('aria-label') ?? '')
      .find((label) => label.includes('Taux sans risque retenu'));
    expect(info).toContain('3,5\u202f% par an');
    expect(info).not.toContain('2 % par an');
  });

  it('leaves the figures empty and says why when no lot covers the lines', async () => {
    get.mockResolvedValue(UNCOVERED);
    renderPage();
    await screen.findByText('Performance des investissements');

    // The value is measured and stays; the money in and everything chained from it
    // reads a dash rather than a confident figure.
    expect(tile('Valeur investie')).toContain('47 000,00 €');
    expect(tile('Investi')).toContain('—');
    expect(tile('Plus-value latente des enveloppes')).toContain('—');
    expect(tile('Volatilité')).toContain('—');
    expect(tile('TRI par an')).toContain('—');
    expect(tile('Sharpe')).toContain('—');

    const note = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(note).toContain("2 lignes investies sur 2 n'ont aucun lot daté");
  });

  it('says where the derived figure comes from and why the others stay empty', async () => {
    get.mockResolvedValue(FROM_COST_BASIS);
    renderPage();
    await screen.findByText('Performance des investissements');

    // Side by side on one card: a figure and four dashes. The tile carries its own
    // provenance, so the reader is not left to work it out from the note alone.
    const invested = tile('Investi');
    expect(invested).toContain('40 000,00 €');
    expect(invested).toContain('prix de revient');
    expect(tile('Plus-value latente des enveloppes')).toContain('7 000,00 €');
    expect(tile('TRI par an')).toContain('—');
    expect(tile('TWR par an')).toContain('—');
    expect(tile('Volatilité')).toContain('—');
    expect(tile('Sharpe')).toContain('—');

    const note = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(note).toContain("calculé d'après vos prix de revient");
    expect(note).toContain('les rendements restent vides');
    // And not the sentence that says every figure is blank, which is no longer true here.
    expect(note).not.toContain('ce que vous avez versé reste inconnu');
  });

  /**
   * The third reservation of this page, beside the lot coverage and the rebuilt past: the
   * stored points taken while a line carried no price. Read back from what the page shows,
   * the source-reading version of this having survived the tag being commented out.
   */
  it('says which stored points were taken with a line unpriced', async () => {
    get.mockResolvedValue({
      ...COVERED,
      seriesGap: { incompletePoints: 4, firstDate: '2026-01-01', lastDate: '2026-04-01' },
    });
    renderPage();
    await screen.findByText('Performance des investissements');

    expect(
      screen
        .getAllByRole('status')
        .map((n) => n.textContent ?? '')
        .join(' '),
    ).toContain('sous-évalués');
  });

  it('says under the euro calendar that the past was rebuilt', async () => {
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
    expect(notes).toContain('12 points reconstitués');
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
    ).not.toContain('points reconstitués');
  });

  it('says the same thing in English', async () => {
    await i18n.changeLanguage('en');
    get.mockResolvedValue(UNCOVERED);
    renderPage();
    await screen.findByText('Investment performance');
    const note = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(note).toContain('2 invested lines of 2 carry no dated lot');
  });

  it('names both sources in English too', async () => {
    await i18n.changeLanguage('en');
    get.mockResolvedValue(FROM_COST_BASIS);
    renderPage();
    await screen.findByText('Investment performance');
    expect(tile('Invested')).toContain('cost prices');
    const note = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(note).toContain('comes from your cost prices');
    expect(note).toContain('returns stay blank');
  });

  /**
   * The two chips of the monthly calendar swap the scope, the unit and the method at
   * once. Read as one selector over one dataset, the reader asks why one grid starts in
   * 2010 and the other does not, which is what the person who wrote the page did. The
   * scope belongs on the chip, not only in the note read afterwards.
   */
  it('names the perimeter and the unit of the calendar on every chip', async () => {
    get.mockResolvedValue({
      ...COVERED,
      monthlyNet: [{ year: 2019, values: Array<number | null>(12).fill(120), annual: 1440 }],
    });
    renderPage();
    await screen.findByText('Performances mensuelles');

    const scope = screen.getByRole('group', { name: 'Périmètre du calendrier' });
    expect(within(scope).getByRole('button', { name: 'Patrimoine total (€)' })).toBeTruthy();
    expect(within(scope).getByRole('button', { name: 'Portefeuille investi (%)' })).toBeTruthy();
    // Neither chip is a bare noun, so neither can read as a unit switch over the same
    // data.
    expect(within(scope).queryByRole('button', { name: 'Patrimoine' })).toBeNull();
    expect(within(scope).queryByRole('button', { name: 'Investi' })).toBeNull();

    // The note the chips point at stays, and the invested one says where its grid
    // starts, which is the question the labels alone cannot answer.
    fireEvent.click(within(scope).getByRole('button', { name: 'Portefeuille investi (%)' }));
    expect(screen.getByText(/Rendement mensuel en %, hors apports/)).toBeTruthy();
    // Where the grid starts is behind the mark on the heading, read once.
    expect(screen.getByLabelText(/La grille commence au premier mois investi/)).toBeTruthy();
  });

  /**
   * A year whose rise really is split between the two drivers, which the covered fixture
   * above is not: its whole 7 000 EUR is market gain and nothing was paid in, so a bridge
   * built on it could print the contributions figure as a zero and look right.
   */
  const SPLIT_YEAR = {
    ...COVERED,
    annual: [{ year: 2026, start: 40000, end: 47000, perfPct: 5, gainEur: 2000, apports: 5000 }],
  };

  /**
   * The waterfall's split, the year's variation divided into contributions and market gain,
   * is already the last bar of « Apports et gains par année » and the last row of the annual
   * table, so it has no card of its own: its figures sit in the first frame, where a reader
   * looks for a headline. The variation, the only one of them written nowhere else, is what
   * this pins.
   */
  it('keeps the three waterfall figures in the first frame, without the frame', async () => {
    get.mockResolvedValue(SPLIT_YEAR);
    renderPage();
    await screen.findByText('Performance des investissements');

    // No heading of its own, in either language.
    expect(screen.queryByText('Cascade du patrimoine')).toBeNull();
    expect(screen.queryByText('Net worth bridge')).toBeNull();

    const strip = within(investmentsCard()).getByText('Patrimoine 2026').parentElement!;
    const text = (strip.textContent ?? '').replace(/\s/g, ' ');
    // The variation, then the two drivers that add up to it, under the labels the yearly
    // chart uses for the same two quantities.
    expect(text).toContain('Variation');
    expect(text).toContain('+7 000,00 €');
    expect(text).toContain('Apports nets');
    expect(text).toContain('+5 000,00 €');
    expect(text).toContain('Gains');
    expect(text).toContain('+2 000,00 €');
  });

  it('does not show the variation when the split is unknown', async () => {
    // No dated lot, so nothing tells a market gain from money paid in: the annual table
    // reads two dashes on that year and the strip has no split to state either.
    get.mockResolvedValue(UNCOVERED);
    renderPage();
    await screen.findByText('Performance des investissements');
    expect(within(investmentsCard()).queryByText('Patrimoine 2026')).toBeNull();
  });

  /**
   * The annual table stated a year as two signed columns and never as one figure, so
   * whether they were to be added up was answered in two places the reader did not look:
   * a formula sharing a footnote with the asterisk of the partial year, and a tooltip on
   * the heading. Fifteen rows of mental arithmetic for the one figure the table is read
   * for.
   */
  describe('the annual summary', () => {
    function annualTable(): HTMLElement {
      return screen.getByText('Variation du patrimoine').closest('table')!;
    }

    function lastRow(): string[] {
      return [...annualTable().querySelectorAll('tbody tr:last-child td')].map((td) =>
        (td.textContent ?? '').replace(/\s/g, ' '),
      );
    }

    it('ends every row with the whole move of the year', async () => {
      get.mockResolvedValue(SPLIT_YEAR);
      renderPage();
      await screen.findByText('Performance des investissements');

      // 2 000 of market gain and 5 000 paid in over an opening 40 000: the last cell is
      // the sum the reader was making by hand, and the share of that opening it is.
      const total = lastRow().at(-1)!;
      expect(total).toContain('7 000,00 €');
      expect(total).toContain('+17,5 %');
    });

    /* Audit finding: 2017 read +4,7 % here against 14,6 % in the heatmap, because the gain
       was divided by the whole net worth, house included. */
    it('prints the market gain in euros without a percentage of the net worth', async () => {
      get.mockResolvedValue(SPLIT_YEAR);
      renderPage();
      await screen.findByText('Performance des investissements');
      const gain = lastRow().at(-3)!;
      expect(gain).toContain('€');
      expect(gain).not.toContain('%');
    });

    it('still states it when the split between the two drivers is unknown', async () => {
      // No dated lot: the two drivers are dashes, and what the net worth did that year is
      // known all the same, being the closing value less the opening one.
      get.mockResolvedValue(UNCOVERED);
      renderPage();
      await screen.findByText('Performance des investissements');

      const cells = lastRow();
      // The market gain is euros only, so one dash; the savings column keeps its share.
      expect(cells.at(-3)).toBe('—');
      expect(cells.at(-2)).toBe('——');
      expect(cells.at(-1)).toContain('7 000,00 €');
    });

    it('prints the reading rule under the table, the mark apart from it', async () => {
      get.mockResolvedValue(SPLIT_YEAR);
      renderPage();
      await screen.findByText('Performance des investissements');

      // Drawn, not behind a mark: this is how the table is read.
      const rule = screen.getByText(/Fin = Début \+ Gain de marché \+ Épargne \/ apports/);
      expect(rule.tagName).toBe('P');
      // And it carries nothing about the year under way, which the asterisk alone marks.
      expect(rule.textContent).not.toContain('*');
      expect(screen.getByText(/année en cours/).textContent).toContain('*');
    });
  });

  /**
   * The order is a decision, not an accident. The index comparison answers the question a
   * reader of a performance page came with, so it comes first after the summary rather
   * than third, and the drawdown rides beside it because a return is only worth what the
   * fall it survived cost. The two dense blocks that carry the history stay last.
   */
  it('orders the blocks the way it was decided', async () => {
    get.mockResolvedValue({ ...SPLIT_YEAR, benchmark: BENCHMARK });
    renderPage();
    await screen.findByText('Performance des investissements');

    expect(blockOrder()).toEqual([
      'Performance des investissements',
      "Performance face à l'indice",
      'Baisse depuis le sommet',
      'Apports et gains par année',
      'Performances mensuelles',
      'Bilan annuel',
    ]);
  });

  /**
   * Two charts of the same shape over the same axis, and neither needs a full row: side by
   * side they cost one row instead of two, and the pair reads as one answer. The grid is
   * what has to stack them on a narrow viewport, so the class that does it is the assertion.
   */
  it('puts the two charts on one row, stacked when narrow', async () => {
    get.mockResolvedValue({ ...COVERED, benchmark: BENCHMARK });
    renderPage();
    await screen.findByText("Performance face à l'indice");

    const row = screen.getByText("Performance face à l'indice").closest('div.grid')!;
    expect(row.className).toContain('grid-cols-2');
    expect(row.className).toContain('max-lg:grid-cols-1');
    // Both cards in it, and nothing else.
    expect(
      within(row as HTMLElement).getByText('Baisse depuis le sommet', { ignore: '.sr-only *' }),
    ).toBeTruthy();
    expect(row.children).toHaveLength(2);
  });

  /**
   * The reference index is the reader's choice, it is stored with their other preferences,
   * and it moves the comparison curve and nothing else.
   *
   * The three cases are the three things that have to hold for the choice to be worth
   * making: the page asks for the stored index rather than a default, picking another one
   * asks the server again and tells it to remember, and the card names the fund whose
   * closes were read instead of leaving the index name to stand for it.
   */
  describe('the reference index', () => {
    it('asks for the index already stored, without waiting for a first choice', async () => {
      prefs.setPreference('benchmark', 'sp500');
      get.mockResolvedValue({ ...COVERED, benchmark: { ...BENCHMARK, key: 'sp500' } });
      renderPage();
      await screen.findByText("Performance face à l'indice");

      expect(get).toHaveBeenCalledWith('/analytics/performance?lang=fr&benchmark=sp500');
    });

    it('asks for the curve again and stores the choice on the server', async () => {
      get.mockResolvedValue({ ...COVERED, benchmark: BENCHMARK });
      renderPage();
      await screen.findByText("Performance face à l'indice");

      fireEvent.click(screen.getByRole('button', { name: /, Indice de référence$/ }));
      const list = screen.getByRole('listbox');
      fireEvent.click(within(list).getByRole('option', { name: 'S&P 500' }));

      // Stored where it survives a reload and another browser, not in this one.
      await vi.waitFor(() =>
        expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { benchmark: 'sp500' }),
      );
      await vi.waitFor(() =>
        expect(get).toHaveBeenCalledWith('/analytics/performance?lang=fr&benchmark=sp500'),
      );
    });

    it('names the fund actually read, and not only the index', async () => {
      get.mockResolvedValue({ ...COVERED, benchmark: BENCHMARK });
      renderPage();
      const card = (await screen.findByText("Performance face à l'indice")).closest(
        '.rounded-card',
      ) as HTMLElement;

      // The base month stays under the chart; the fund, its symbol and the index it
      // replicates are behind the mark on the heading.
      expect(within(card).getByText(/Base 100 en janvier 2025/)).toBeTruthy();
      const said = within(card)
        .getByLabelText(/Portefeuille investi en base TWR/)
        .getAttribute('aria-label')!;
      expect(said).toContain('Mappemonde Actions Swap UCITS ETF EUR Acc');
      expect(said).toContain('CW8.PA');
      expect(said).toContain('MSCI World');
      // And the drawn line is labelled by what is drawn.
      expect(within(card).getByText('MSCI World (CW8.PA)')).toBeTruthy();
    });
  });

  it('lets the drawdown take the whole row with no index to compare against', async () => {
    // No benchmark: a lone card in a two-column grid would sit in half a row for nothing.
    get.mockResolvedValue({ ...COVERED, benchmark: null });
    renderPage();
    await screen.findByText('Baisse depuis le sommet', { ignore: '.sr-only *' });

    const row = screen
      .getByText('Baisse depuis le sommet', { ignore: '.sr-only *' })
      .closest('div.grid')!;
    expect(row.className).not.toContain('grid-cols-2');
    expect(row.children).toHaveLength(1);
  });
});

/**
 * What this page says to a reader who owns something and has invested none of it.
 *
 * The question it asks is what *it* measures, and it measures an invested portfolio: a
 * current account produces a value, a snapshot and therefore a year in the annual table
 * while there is still nothing to measure. The door used to be "is every series empty",
 * and that reader, who had just done the one thing the welcome card asked of them, lost
 * the sentence saying what the page is for and got a grid of dashes in its place.
 */
describe('a book with nothing invested in it', () => {
  /** A current account and a passbook: value, one month of history, no invested line. */
  const CASH_ONLY = {
    ...COVERED,
    summary: {
      ...COVERED.summary,
      totalValue: 10740.33,
      investedValue: 0,
      contributionsNet: null,
      contributionsSource: null,
      unrealizedGain: null,
      unrealizedGainPct: null,
      tri: null,
      ttwr: null,
      volatility: null,
      sharpe: null,
      feesTotal: 0,
    },
    lotCoverage: { investedLines: 0, linesWithLots: 0, linesWithoutLots: 0, linesWithoutPrice: 0 },
    monthly: [{ year: 2026, values: Array<number | null>(12).fill(null), annual: null }],
    annual: [
      { year: 2026, start: 10740.33, end: 10740.33, perfPct: null, gainEur: null, apports: null },
    ],
    drawdownPerf: { current: 0, max: 0, series: [{ date: '2026-10-07', dd: 0 }] },
  };

  it('says what the page is for rather than drawing a grid of dashes', async () => {
    get.mockResolvedValue(CASH_ONLY);
    renderPage();

    expect(await screen.findByText('Pas encore de performance à mesurer')).toBeTruthy();
    expect(screen.queryByText('Performance des investissements')).toBeNull();
    expect(screen.queryByText('Bilan annuel')).toBeNull();
  });

  it('asks for the thing that is missing, which is not an account', async () => {
    get.mockResolvedValue(CASH_ONLY);
    renderPage();
    await screen.findByText('Pas encore de performance à mesurer');

    // Two accounts already, so "Ajouter un compte" names the one step already taken.
    expect(screen.getByRole('link', { name: 'Ajouter un investissement' })).toBeTruthy();
  });

  it('still asks for an account from a reader who owns nothing at all', async () => {
    get.mockResolvedValue({ ...CASH_ONLY, summary: { ...CASH_ONLY.summary, totalValue: 0 } });
    renderPage();
    await screen.findByText('Pas encore de performance à mesurer');

    expect(screen.getByRole('link', { name: 'Ajouter un compte' })).toBeTruthy();
  });

  it('keeps its figures for a book whose invested lines are all unquoted', async () => {
    // Nothing quotes them, so every euro figure is a dash; the reader owns those lines
    // all the same, and the page owes them the reserve rather than an invitation.
    get.mockResolvedValue({
      ...CASH_ONLY,
      lotCoverage: { ...CASH_ONLY.lotCoverage, linesWithoutPrice: 2 },
    });
    renderPage();

    expect(await screen.findByText('Performance des investissements')).toBeTruthy();
    expect(screen.queryByText('Pas encore de performance à mesurer')).toBeNull();
  });

  it('keeps its figures for a book sold since, which still has months to show', async () => {
    get.mockResolvedValue({
      ...CASH_ONLY,
      monthly: [{ year: 2024, values: [1.2, null, -0.4, ...Array(9).fill(null)], annual: 0.8 }],
    });
    renderPage();

    expect(await screen.findByText('Performance des investissements')).toBeTruthy();
    expect(screen.queryByText('Pas encore de performance à mesurer')).toBeNull();
  });
});

/**
 * "Valeur investie" sat between two tiles that mask theirs and drew its own euros in
 * clear, which is the whole leak: the reader cannot tell the mode is half on.
 */
describe('Performance with the switch on', () => {
  it('draws no amount anywhere on the page', async () => {
    prefs.adoptServerPreferences({ amountsHidden: true });
    get.mockResolvedValue(COVERED);
    renderPage();
    await screen.findByText('Performance des investissements');

    expect(amountsOnScreen()).toEqual([]);
  });

  it('draws the invested value again with the switch off', async () => {
    get.mockResolvedValue(COVERED);
    renderPage();
    await screen.findByText('Performance des investissements');

    expect(tile('Valeur investie')).toContain('47 000,00 €');
  });
});
