import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { PREF_LANG_KEY } from '../lib/prefs';
import type { DashboardData } from '../components/NetWorthOverviewCard';

installLocalStorage();

const get = vi.fn();

vi.mock('../lib/api', () => ({
  api: { get: (path: string) => get(path), post: vi.fn(), patch: vi.fn(), del: vi.fn() },
}));

/** recharts measures its container, and jsdom lays nothing out. See Evolution.test.tsx. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 288, top: 0, left: 0, right: 640, bottom: 288, x: 0, y: 0 }) as DOMRect;

const { Evolution } = await import('./Evolution');
const { NetWorthOverviewCard } = await import('../components/NetWorthOverviewCard');
const i18n = (await import('../i18n')).default;

/**
 * The same period and the same wealth, announced by the two screens that announce it.
 *
 * /patrimoine with its window chip on "Tout" and /patrimoine's evolution page cover the
 * same history of the same portfolio, and they printed two different percentages in two
 * pills drawn alike. The wealth screen read `WindowChange` -- modified Dietz, the gain
 * net of the reader's own deposits over the capital that was really at work. The
 * evolution page recomputed `(last - first) / first` from the points it had drawn, which
 * is the gross move of the value with every deposit counted as growth. Nothing on either
 * screen said which was which, and the API's own rule says there is one definition of
 * performance in this application (`account-performance.service.ts`).
 *
 * The figures below are built so that the two readings cannot agree by accident: the
 * portfolio ends 15 000 above where it started and 10 000 of that was paid in, so the
 * gross reading is 15,00 % and the honest one is 4,76 %. A screen that went back to
 * computing its own would print the first, and this file would say so.
 */
const START = '100000';
const END = '115000';
const CONTRIBUTIONS = '10000';
/** 5 000 of gain over 100 000 opening plus the weighted half of the 10 000 paid in. */
const NET_PCT = 4.76;
const NET_ABS = '5000';
const INVESTED = '105000';

/** What the gross reading would have printed, and what neither screen may print. */
const GROSS_PCT_TEXT = '+15,00 %';
const GROSS_ABS_TEXT = '+15 000,00 €';

const dashboard = (over: Partial<DashboardData> = {}): DashboardData =>
  ({
    window: 'all',
    category: 'all',
    categories: null,
    netWorth: { gross: END, liabilities: '0.00', net: END },
    pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    accounts: [],
    series: [
      { date: '2025-01-31', net: START, gross: START, incomplete: false },
      { date: '2026-08-31', net: END, gross: END, incomplete: false },
    ],
    stackCategories: null,
    stackAccounts: null,
    stackMismatch: null,
    seriesGap: null,
    seriesAssumption: null,
    change: {
      startValue: START,
      endValue: END,
      from: null,
      contributions: CONTRIBUTIONS,
      abs: NET_ABS,
      invested: INVESTED,
      pct: NET_PCT,
    },
    changeGross: null,
    flowsKnown: true,
    ...over,
  }) as DashboardData;

/**
 * The analytics answer behind the evolution curve, with the very points the page used to
 * do its own arithmetic on: 100 000 to 115 000, which is the 15 % the summary must no
 * longer print.
 */
const analytics = {
  rate: 5,
  categories: [{ key: 'investissement', label: 'Actions & Fonds' }],
  series: [
    {
      date: '2025-01-31',
      total: Number(START),
      titres: Number(START),
      liquidites: 0,
      dettes: 0,
      incomplete: false,
    },
    {
      date: '2026-08-31',
      total: Number(END),
      titres: Number(END),
      liquidites: 0,
      dettes: 0,
      incomplete: false,
    },
  ],
  drift: [],
  drawdown: { current: 0, max: null, series: [] },
  milestones: [],
  seriesGap: null,
  seriesAssumption: null,
};

function serve(data: DashboardData) {
  get.mockImplementation((path: string) =>
    Promise.resolve(path.startsWith('/dashboard') ? data : analytics),
  );
}

function renderIn(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

/** The evolution page's summary tiles, once its two answers are in. */
async function evolutionSummary() {
  renderIn(<Evolution />);
  await screen.findByText('Évolution du portefeuille');
}

/** The wealth card as /patrimoine draws it, on the window the chips call "Tout". */
function wealthCard(data: DashboardData) {
  renderIn(
    <NetWorthOverviewCard
      data={data}
      window="all"
      onWindowChange={() => {}}
      chartHeightClass="h-72"
    />,
  );
}

beforeAll(async () => {
  localStorage.setItem(PREF_LANG_KEY, 'fr');
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('la variation annoncee par les deux ecrans du meme patrimoine', () => {
  it('donne le meme pourcentage sur /patrimoine et sur la page evolution', async () => {
    serve(dashboard());
    await evolutionSummary();
    expect(screen.getByText('+4,76 %')).toBeTruthy();
    cleanup();

    wealthCard(dashboard());
    expect(screen.getByText('+4,76 %')).toBeTruthy();
  });

  it('donne les memes euros, qui sont le gain et non le mouvement de la valeur', async () => {
    serve(dashboard());
    await evolutionSummary();
    expect(screen.getByText('+5 000,00 €')).toBeTruthy();
    cleanup();

    wealthCard(dashboard());
    expect(screen.getByText('+5 000,00 €')).toBeTruthy();
  });

  it("n'annonce nulle part la variation brute, apports du lecteur compris", async () => {
    serve(dashboard());
    await evolutionSummary();
    // What the page printed before: 115 000 - 100 000 over 100 000, the 10 000 the reader
    // paid in counted as growth of their wealth.
    expect(screen.queryByText(GROSS_PCT_TEXT)).toBeNull();
    expect(screen.queryByText(GROSS_ABS_TEXT)).toBeNull();
    cleanup();

    wealthCard(dashboard());
    expect(screen.queryByText(GROSS_PCT_TEXT)).toBeNull();
    expect(screen.queryByText(GROSS_ABS_TEXT)).toBeNull();
  });

  it('dit sur les deux ecrans, a la meme precision, une variation sans apport', async () => {
    // The case where gross and net coincide, so the only thing left to disagree about is
    // how the same number is written: two decimals on both, not one here and two there.
    const flat = dashboard({
      change: {
        startValue: START,
        endValue: END,
        from: null,
        contributions: '0',
        abs: '15000',
        invested: START,
        pct: 15,
      },
    });
    serve(flat);
    await evolutionSummary();
    expect(screen.getByText('+15,00 %')).toBeTruthy();
    cleanup();

    wealthCard(flat);
    expect(screen.getByText('+15,00 %')).toBeTruthy();
  });

  it("n'affirme aucune stabilite quand le patrimoine n'a jamais ete mesure deux fois", async () => {
    // One stored point: `WindowChange` is null, and both screens used to coerce that to
    // `+0,00 €`, which says the wealth held still over a period nobody observed twice.
    const once = dashboard({ change: null });
    serve(once);
    await evolutionSummary();
    expect(screen.queryByText('+0,00 €')).toBeNull();
    expect(screen.queryByText('0,00 %')).toBeNull();
    cleanup();

    wealthCard(once);
    expect(screen.queryByText('+0,00 €')).toBeNull();
    expect(screen.queryByText('0,00 %')).toBeNull();
  });
});
