import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';
import { amountsOnScreen } from '../test/text';

installLocalStorage();

const { get } = await import('../test/doubles/api');

// The card carries `HistoryBackfill`, which asks who is reading before it offers the
// demonstration account a write the API would refuse.
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false } }));

const { Evolution } = await import('./Evolution');
const { PrivacyProvider } = await import('../lib/privacy');
const { adoptServerPreferences, clearPreferences } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

stubElementRect(640, 288);

/**
 * The page draws eight years of net worth from stored points, and a point taken
 * while a source was down weighs its unpriced lines at zero: the curve dips, and
 * nothing on screen said the dip may never have happened. The API reads the
 * freshness each point recorded back out; this proves the page shows it.
 */
function payload(seriesGap: unknown, seriesAssumption: unknown = null, incompleteFeb = false) {
  return {
    rate: 5,
    categories: [{ key: 'investissement', label: 'Actions & fonds' }],
    series: [
      {
        date: '2026-01-31',
        total: 1000,
        titres: 1000,
        liquidites: 0,
        dettes: 0,
        incomplete: false,
      },
      {
        date: '2026-02-28',
        total: 400,
        titres: 400,
        liquidites: 0,
        dettes: 0,
        incomplete: incompleteFeb,
      },
      {
        date: '2026-03-31',
        total: 1100,
        titres: 1100,
        liquidites: 0,
        dettes: 0,
        incomplete: false,
      },
    ],
    drift: [],
    drawdown: { current: 0, max: -60, series: [] },
    milestones: [],
    seriesGap,
    seriesAssumption,
  };
}

/**
 * What GET /dashboard answers, which this page now reads for its three summary tiles.
 *
 * The whole point of the change under test: the figures above the curve are the wealth
 * screen's own, so they come from the wealth screen's route, and this file has to serve
 * both routes rather than one answer to every call.
 */
function wealth(over: Record<string, unknown> = {}) {
  return {
    window: 'all',
    category: 'all',
    categories: null,
    netWorth: { gross: '1100.00', liabilities: '0.00', net: '1100.00' },
    pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    accounts: [],
    series: [],
    stackCategories: null,
    stackAccounts: null,
    stackMismatch: null,
    seriesGap: null,
    seriesAssumption: null,
    change: {
      startValue: '1000',
      endValue: '1100',
      contributions: '0',
      abs: '100',
      invested: '1000',
      pct: 10,
    },
    changeGross: null,
    flowsKnown: true,
    ...over,
  };
}

/** The two routes the page reads, told apart by path. */
function serve(analytics: unknown, dashboard: unknown = wealth(), performance: unknown = null) {
  get.mockImplementation((path: string) =>
    Promise.resolve(
      path.startsWith('/dashboard')
        ? dashboard
        : path.startsWith('/analytics/performance')
          ? performance
          : analytics,
    ),
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Inside a router: the empty state offers a way out, and a `Link` with no router above
  // it takes the whole render down.
  return render(
    <PrivacyProvider>
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <Evolution />
        </QueryClientProvider>
      </MemoryRouter>
    </PrivacyProvider>,
  );
}

/** Same thing, with the payload set first: the charts are read out of the DOM. */
function renderWith(body: unknown) {
  serve(body);
  return renderPage();
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  clearPreferences();
  vi.clearAllMocks();
});

describe('Evolution', () => {
  it('says under the curve that a dip may never have happened', async () => {
    serve(payload({ incompletePoints: 1, firstDate: '2026-02-28', lastDate: '2026-02-28' }));
    renderPage();
    // The loading state carries a role=status of its own, so wait for the card.
    await screen.findByText('Évolution du portefeuille');
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 point du 28 févr. 2026');
    // Date shown through the reader's own format preference, hence the short month.
    expect(note.textContent).toContain('28 févr. 2026');
  });

  /* The band stacked over the cash is every category but the current accounts and the
     books, real estate included: on the demo it stood at 400 k€ under the name "Titres",
     beside 86 k€ of shares and funds everywhere else. */
  it('names the band over the cash for all it holds, not for the securities', async () => {
    serve(payload(null));
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    expect(screen.getByText('Autres actifs', { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.queryByText('Titres')).toBeNull();
  });

  it('says nothing when every point taken was complete', async () => {
    serve(payload(null));
    renderPage();
    // The heading proves the page rendered before we conclude the note is absent.
    await screen.findByText('Évolution du portefeuille');
    expect(screen.queryByRole('status')).toBeNull();
  });

  /* The page carries no period control, and it never will: the summary reads the wealth
     screen's answer for the whole history. So the label has to name that span itself,
     rather than point at a selector that is not there. */
  it('names the span of the change rather than calling it "la période"', async () => {
    serve(payload(null));
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    expect(screen.getByText('Variation depuis le début')).toBeTruthy();
    expect(screen.queryByText('Variation sur la période')).toBeNull();

    await i18n.changeLanguage('en');
    cleanup();
    renderPage();
    await screen.findByText('Portfolio evolution');
    expect(screen.getByText('Change since inception')).toBeTruthy();
    expect(screen.queryByText('Change over the period')).toBeNull();
    await i18n.changeLanguage('fr');
  });

  /* "Depuis le début" reads as the day the oldest account was opened, and the figure is
     measured from the oldest point the history holds, which is a different day. The label
     names it rather than leaving the reader with a word for it. */
  it('names the day the change is measured from', async () => {
    serve(
      payload(null),
      wealth({
        series: [
          { date: '2024-03-31', net: '1000', gross: '1000', incomplete: false },
          { date: '2026-03-31', net: '1100', gross: '1100', incomplete: false },
        ],
      }),
    );
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    expect(screen.getByText('Variation depuis le 31 mars 2024')).toBeTruthy();
    expect(screen.queryByText('Variation depuis le début')).toBeNull();
    // And what that day is, which a date alone does not say.
    expect(screen.getByLabelText(/premier point enregistré/)).toBeTruthy();
  });

  /* From the audit of the screens: the info said deposits were neutralised while the
     figure counted 221 634 € of savings, and the worst drawdown tile was a 2 177 € dip
     in 2015 printed as -48,52 %. */
  it('splits the change into savings and market, and shows no drawdown tile', async () => {
    serve(
      { ...payload(null), drawdown: { current: -10, max: -60, series: [] } },
      wealth({
        change: {
          startValue: '1000',
          endValue: '1100',
          contributions: '0',
          abs: '241624.63',
          invested: '1000',
          pct: 10,
        },
      }),
      {
        annual: [
          { year: 2025, start: 0, end: 100000, perfPct: 0, gainEur: 10000, apports: 90000 },
          { year: 2026, start: 100000, end: 341624.63, perfPct: 0, gainEur: 0, apports: 131633.67 },
        ],
      },
    );
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    expect(await screen.findByText(/dont 221 633,67 € d'épargne/)).toBeTruthy();
    expect(screen.getByText(/19 990,96 € de marché/)).toBeTruthy();
    expect(screen.queryByText('Baisse maximale du patrimoine')).toBeNull();
    expect(screen.queryByText(/neutralisés/)).toBeNull();
  });

  it("says the start of the curve was rebuilt with today's quantity", async () => {
    // The other thing the curve does not say: before the first stored point, the
    // past is rebuilt at the price of the day and, for want of a dated lot, at the
    // quantity held today. A line bought last month gives years of wealth.
    serve(payload(null, { assumedPoints: 2, firstDate: '2025-01-31', lastDate: '2025-02-28' }));
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 points reconstitués');
    // Why the past was rebuilt is behind the mark beside the sentence.
    expect(within(note).getByLabelText(/faute de lot daté/)).toBeTruthy();
    expect(note.textContent).toContain('31 janv. 2025');
  });

  it('says both when the curve has both defects', async () => {
    serve(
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

  // In a block of its own, so the switch happens before anything is mounted and the
  // language is put back by the teardown rather than by the test: switching inside a
  // test re-renders what is on screen, and what the next test then reads depends on
  // when that settles.
  describe('in English', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('en');
    });

    it('says it in English too', async () => {
      serve(payload(null, { assumedPoints: 1, firstDate: '2025-01-31', lastDate: '2025-01-31' }));
      renderPage();
      await screen.findByText('Portfolio evolution');
      expect(screen.getByRole('status').textContent).toContain('the quantity held today');
    });
  });

  /**
   * The sentence under the curve says how many points were understated. It cannot say
   * which, and the drawing has to: until now a point taken during an outage was drawn
   * exactly like the others, so the dip it leaves read as a fall that happened.
   */
  describe('the point taken during an outage is drawn apart', () => {
    const outage = () =>
      payload({ incompletePoints: 1, firstDate: '2026-02-28', lastDate: '2026-02-28' }, null, true);

    // Named rather than taken first: the drift chart is drawn above this one, and the
    // name is the one `ChartFrame` hands recharts for the reader who tabs into it.
    const svgOf = (container: HTMLElement) =>
      container.querySelector('svg[aria-label="Évolution du portefeuille"]')!;

    it('draws the segments touching it dashed and the point as a hollow ring', async () => {
      const { container } = renderWith(outage());
      await screen.findByText('Évolution du portefeuille');
      const svg = svgOf(container);
      // The dash and the ring, both read off the drawing itself: a mark that only
      // exists in a prop is a mark nobody sees.
      const dashed = [...svg.querySelectorAll('path.recharts-curve')].filter(
        (p) => p.getAttribute('stroke-dasharray') === '2 4',
      );
      expect(dashed.length).toBeGreaterThan(0);
      const hollow = [...svg.querySelectorAll('circle')].filter(
        (c) => c.getAttribute('fill') === 'var(--surface)',
      );
      expect(hollow).toHaveLength(1);
      // And it is a shape, not a colour: the ring and the plain line are drawn in the
      // very same ink, so a reader who cannot separate two hues still sees the mark.
      expect(hollow[0]!.getAttribute('stroke')).toBe('var(--ink)');

      // The plain line gives the marked stretch up rather than drawing it underneath:
      // its path breaks in two, which is what leaves the dash something to say.
      const plain = [...svg.querySelectorAll('path.recharts-line-curve')].find(
        (p) => p.getAttribute('stroke-dasharray') === '4 3',
      )!;
      expect((plain.getAttribute('d') ?? '').match(/M/g)).toHaveLength(2);
    });

    it('marks nothing when every point was complete', async () => {
      const { container } = renderWith(payload(null));
      await screen.findByText('Évolution du portefeuille');
      const svg = svgOf(container);
      expect(
        [...svg.querySelectorAll('circle')].filter((c) => c.getAttribute('r') === '4'),
      ).toEqual([]);
      expect(screen.queryByText(/point creux/i)).toBeNull();
    });

    it('says in the legend what the mark means, in French and in English', async () => {
      renderWith(outage());
      await screen.findByText('Évolution du portefeuille');
      expect(screen.getByText(/Trait discontinu et point creux/)).toBeTruthy();
      cleanup();

      await i18n.changeLanguage('en');
      renderWith(outage());
      await screen.findByText('Portfolio evolution');
      expect(screen.getByText(/Dashed line and hollow point/)).toBeTruthy();
    });
  });

  it('offers a marker at the month the arrow keys reach, as a click does', async () => {
    const { container } = renderWith(payload(null));
    await screen.findByText('Évolution du portefeuille');
    const svg = container.querySelector<SVGElement>('svg[aria-label="Évolution du portefeuille"]')!;
    const frame = () => act(() => new Promise((r) => requestAnimationFrame(r)));
    // Tabbing in puts recharts on the first point; that alone offers nothing.
    act(() => svg.focus());
    await frame();
    expect(screen.queryByRole('button', { name: /^Ajouter un repère/ })).toBeNull();
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    await frame();
    expect(screen.getByRole('button', { name: 'Ajouter un repère en févr. 2026' })).toBeTruthy();
  });
});

/**
 * One point is not a history.
 *
 * A reader who added their first account was handed "variation sur la période 0,00 € /
 * 0,00 %", a largest drawdown of 0,00 % and a curve of a single dot: four figures all
 * saying the same nothing, in place of the sentence that says what the page will show and
 * when. What is waited for there is a day, not a decision, so the way out goes with it.
 */
describe('a history of one point', () => {
  const ONE_POINT = {
    rate: 5,
    categories: [{ key: 'courant', label: 'Comptes courants' }],
    series: [
      {
        date: '2026-10-07',
        total: 10740.33,
        titres: 0,
        liquidites: 10740.33,
        dettes: 0,
        incomplete: false,
      },
    ],
    drift: [{ date: '2026-10-07', byCat: { courant: 100 } }],
    drawdown: { current: 0, max: 0, series: [{ date: '2026-10-07', dd: 0 }] },
    milestones: [],
    seriesGap: null,
    seriesAssumption: null,
  };

  beforeEach(async () => {
    await i18n.changeLanguage('fr');
  });

  it('says so instead of drawing a curve of one dot', async () => {
    renderWith(ONE_POINT);
    expect(await screen.findByText("Pas encore d'historique")).toBeTruthy();
    expect(screen.queryByText('Évolution du portefeuille')).toBeNull();
    expect(screen.queryByText('Variation depuis le début')).toBeNull();
  });

  it('waits for the second point rather than asking for an account again', async () => {
    renderWith(ONE_POINT);
    await screen.findByText("Pas encore d'historique");

    expect(screen.queryByRole('link', { name: 'Ajouter un compte' })).toBeNull();
    expect(screen.getByText(/le deuxième arrive demain/)).toBeTruthy();
  });

  it('still asks for an account when nothing has been recorded at all', async () => {
    renderWith({
      ...ONE_POINT,
      series: [],
      drift: [],
      drawdown: { current: 0, max: 0, series: [] },
    });
    await screen.findByText("Pas encore d'historique");

    expect(screen.getByRole('link', { name: 'Ajouter un compte' })).toBeTruthy();
    expect(screen.getByText(/Le premier point apparaît dès demain/)).toBeTruthy();
  });

  it('draws the page as soon as there are two points to join', async () => {
    renderWith({
      ...ONE_POINT,
      series: [
        ...ONE_POINT.series,
        {
          date: '2026-10-08',
          total: 10750,
          titres: 0,
          liquidites: 10750,
          dettes: 0,
          incomplete: false,
        },
      ],
    });
    expect(await screen.findByText('Évolution du portefeuille')).toBeTruthy();
    expect(screen.queryByText("Pas encore d'historique")).toBeNull();
  });
});

/**
 * The three tiles over the curve are the wealth screen's own figures, and the switch that
 * hides them there has to hide them here. "Variation depuis le début" drew its euros in
 * clear between a masked net worth and a percentage, which is the shape of leak anyone
 * reading the screenshot spots first.
 */
describe('Evolution with the switch on', () => {
  it('draws no amount anywhere on the page', async () => {
    adoptServerPreferences({ amountsHidden: true });
    serve(payload(null));
    renderPage();
    await screen.findByText('Évolution du portefeuille');

    expect(amountsOnScreen()).toEqual([]);
  });

  it('draws the change again with the switch off', async () => {
    // Without this the case above would pass on a page drawing no figure at all.
    serve(payload(null));
    renderPage();
    await screen.findByText('Évolution du portefeuille');

    expect(screen.getByText('+100,00 €')).toBeTruthy();
  });
});

/**
 * Audit finding: Performance named the invested portfolio and was mostly about the net worth.
 * The yearly bridge, the yearly table and the monthly euro calendar describe the whole net
 * worth, savings included, so they sit here and Performance keeps the invested portfolio.
 */
describe('the net worth blocks that used to sit on Performance', () => {
  const SPLIT_YEAR = {
    annual: [{ year: 2026, start: 40000, end: 47000, perfPct: 5, gainEur: 2000, apports: 5000 }],
    monthlyNet: [{ year: 2026, values: Array<number | null>(12).fill(120), annual: 1440 }],
    note: 'Estimation simplifiée.',
    seriesAssumption: null,
  };

  // The table needs 54rem of room to stay a table; the file's 640px box would make it a list.
  beforeEach(() => {
    Element.prototype.getBoundingClientRect = () => ({ width: 1280, height: 288 }) as DOMRect;
  });

  /** Two points, so the page has a history to draw rather than its empty state. */
  const history = () => payload(null);

  const blockHeadings = () =>
    screen.getAllByRole('heading', { level: 2 }).map((h) => (h.textContent ?? '').trim());

  function annualTable(): HTMLElement {
    return screen.getByText('Variation du patrimoine').closest('table')!;
  }
  const lastRow = () =>
    [...annualTable().querySelectorAll('tbody tr:last-child td')].map((td) =>
      (td.textContent ?? '').replace(/\s/g, ' '),
    );

  it('draws the yearly bridge, the monthly euro calendar and the yearly table after the curve', async () => {
    serve(history(), wealth(), SPLIT_YEAR);
    renderPage();
    await screen.findByText('Bilan annuel');
    expect(blockHeadings().slice(-3)).toEqual([
      'Apports et gains par année',
      'Variation mensuelle du patrimoine',
      'Bilan annuel',
    ]);
    // No switch to the invested portfolio: that reading stays on Performance.
    expect(screen.queryByRole('group', { name: 'Périmètre du calendrier' })).toBeNull();
  });

  it('ends every row of the table with the whole move of the year', async () => {
    serve(history(), wealth(), SPLIT_YEAR);
    renderPage();
    await screen.findByText('Bilan annuel');
    // 2 000 of market gain and 5 000 paid in over an opening 40 000.
    const total = lastRow().at(-1)!;
    expect(total).toContain('7 000,00 €');
    expect(total).toContain('+17,5 %');
  });

  /* Audit finding: 2017 read +4,7 % here against 14,6 % in the heatmap, because the gain
     was divided by the whole net worth, house included. */
  it('prints the market gain in euros without a percentage of the net worth', async () => {
    serve(history(), wealth(), SPLIT_YEAR);
    renderPage();
    await screen.findByText('Bilan annuel');
    const gain = lastRow().at(-3)!;
    expect(gain).toContain('€');
    expect(gain).not.toContain('%');
  });

  it('still states the year when the split between the two drivers is unknown', async () => {
    serve(history(), wealth(), {
      ...SPLIT_YEAR,
      annual: [
        { year: 2026, start: 40000, end: 47000, perfPct: null, gainEur: null, apports: null },
      ],
    });
    renderPage();
    await screen.findByText('Bilan annuel');
    const cells = lastRow();
    expect(cells.at(-3)).toBe('—');
    expect(cells.at(-2)).toBe('——');
    expect(cells.at(-1)).toContain('7 000,00 €');
  });

  it('says under the euro calendar that the past was rebuilt', async () => {
    serve(history(), wealth(), {
      ...SPLIT_YEAR,
      seriesAssumption: { assumedPoints: 12, firstDate: '2019-01-31', lastDate: '2019-12-31' },
    });
    renderPage();
    await screen.findByText('Variation mensuelle du patrimoine');
    const notes = screen
      .getAllByRole('status')
      .map((n) => n.textContent ?? '')
      .join(' ');
    expect(notes).toContain('12 points reconstitués');
    expect(notes).toContain('quantités détenues aujourd');
  });
});
