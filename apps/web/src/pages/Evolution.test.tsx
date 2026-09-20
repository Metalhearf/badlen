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
 * jsdom lays nothing out, so recharts' responsive container measures a box of zero
 * and draws no SVG at all. Both halves are needed: the observer it constructs on
 * mount, and the size it reads from the element before observing. Without them the
 * assertions below on the drawing would pass on an empty document.
 */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 288, top: 0, left: 0, right: 640, bottom: 288, x: 0, y: 0 }) as DOMRect;

/**
 * The page draws eight years of net worth from stored points, and a point taken
 * while a source was down weighs its unpriced lines at zero: the curve dips, and
 * nothing on screen said the dip may never have happened. The API reads the
 * freshness each point recorded back out; this proves the page shows it.
 */
function payload(seriesGap: unknown, seriesAssumption: unknown = null, incompleteFeb = false) {
  return {
    rate: 5,
    categories: [{ key: 'investissement', label: 'Actions & Fonds' }],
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
function serve(analytics: unknown, dashboard: unknown = wealth()) {
  get.mockImplementation((path: string) =>
    Promise.resolve(path.startsWith('/dashboard') ? dashboard : analytics),
  );
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Evolution />
    </QueryClientProvider>,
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
  vi.clearAllMocks();
});

describe('Evolution', () => {
  it('dit sous la courbe que le creux de fevrier peut ne pas avoir eu lieu', async () => {
    serve(payload({ incompletePoints: 1, firstDate: '2026-02-28', lastDate: '2026-02-28' }));
    renderPage();
    // The loading state carries a role=status of its own, so wait for the card.
    await screen.findByText('Évolution du portefeuille');
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 point de cette courbe');
    // Date shown through the reader's own format preference, hence the short month.
    expect(note.textContent).toContain('28 févr. 2026');
  });

  it('ne dit rien quand tous les points releves etaient complets', async () => {
    serve(payload(null));
    renderPage();
    // The heading proves the page rendered before we conclude the note is absent.
    await screen.findByText('Évolution du portefeuille');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('dit que le debut de la courbe a ete reconstitue avec la quantite du jour', async () => {
    // The other thing the curve does not say: before the first stored point, the
    // past is rebuilt at the price of the day and, for want of a dated lot, at the
    // quantity held today. A line bought last month gives years of wealth.
    serve(payload(null, { assumedPoints: 2, firstDate: '2025-01-31', lastDate: '2025-02-28' }));
    renderPage();
    await screen.findByText('Évolution du portefeuille');
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 points de cette courbe');
    expect(note.textContent).toContain('faute de lots datés');
    expect(note.textContent).toContain('31 janv. 2025');
  });

  it('dit les deux quand la courbe a les deux defauts', async () => {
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

  it('le dit aussi en anglais', async () => {
    await i18n.changeLanguage('en');
    serve(payload(null, { assumedPoints: 1, firstDate: '2025-01-31', lastDate: '2025-01-31' }));
    renderPage();
    await screen.findByText('Portfolio evolution');
    expect(screen.getByRole('status').textContent).toContain('the quantity held today');
    await i18n.changeLanguage('fr');
  });

  /**
   * The sentence under the curve says how many points were understated. It cannot say
   * which, and the drawing has to: until now a point taken during an outage was drawn
   * exactly like the others, so the dip it leaves read as a fall that happened.
   */
  describe('le point releve pendant une panne est dessine a part', () => {
    const outage = () =>
      payload({ incompletePoints: 1, firstDate: '2026-02-28', lastDate: '2026-02-28' }, null, true);

    const svgOf = (container: HTMLElement) => container.querySelector('svg.recharts-surface')!;

    it('trace les segments qui le touchent en pointilles et le point en cercle creux', async () => {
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

    it('ne marque rien quand tous les points etaient complets', async () => {
      const { container } = renderWith(payload(null));
      await screen.findByText('Évolution du portefeuille');
      const svg = svgOf(container);
      expect(
        [...svg.querySelectorAll('circle')].filter((c) => c.getAttribute('r') === '4'),
      ).toEqual([]);
      expect(screen.queryByText(/point creux/i)).toBeNull();
    });

    it('dit dans la legende ce que le repere veut dire, en francais et en anglais', async () => {
      renderWith(outage());
      await screen.findByText('Évolution du portefeuille');
      expect(screen.getByText(/Trait discontinu et point creux/)).toBeTruthy();
      cleanup();

      await i18n.changeLanguage('en');
      renderWith(outage());
      await screen.findByText('Portfolio evolution');
      expect(screen.getByText(/Dashed line and hollow point/)).toBeTruthy();
      await i18n.changeLanguage('fr');
    });
  });
});
