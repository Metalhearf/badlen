import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../../test/localStorage';
import type { DashboardData } from '../NetWorthOverviewCard';

installLocalStorage();

const { get } = await import('../../test/doubles/api');

const i18n = (await import('../../i18n')).default;
const { PREF_LANG_KEY } = await import('../../lib/preferences');
// Loaded before anything renders: recharts is a large module graph, and a `lazy` boundary
// that has to transform it inside a test body spends most of a `waitFor` budget on it.
const { PerformanceRow, PREF_CATEGORY_VIEW_KEY } = await import('./PerformanceRow');

/**
 * What a category's page shows when the reader asks for the composition.
 *
 * The bands are drawn on the pages where the curve already is, at the grain of the
 * account. The drawing itself is `NetWorthStack`, tested one level up on categories; what
 * is asserted here is everything around it, the control and its persistence, the words a
 * band is named with, and the one confession the whole thing turns on.
 *
 * recharts draws into a box jsdom gives no width, so as up there the assertions are on
 * what the tab writes in HTML: the control, its state, and the legend under the drawing.
 */
const BANDS = [
  {
    key: 'acc-live',
    name: 'Livret A',
    institution: 'Banque du Toucan',
    accounts: 1,
    archived: false,
    staleFrom: null,
  },
  {
    key: 'acc-left',
    name: 'PEL',
    institution: 'Banque du Martinet',
    accounts: 1,
    archived: true,
    staleFrom: '2026-03-01',
  },
];

/** Three drawn points of a savings category made of one live passbook and one closed. */
const SERIES = [
  {
    date: '2026-01-01',
    net: '25652.00',
    gross: '25652.00',
    incomplete: false,
    byAccount: { 'acc-live': '24452.00', 'acc-left': '1200.00' },
  },
  {
    date: '2026-02-01',
    net: '26179.00',
    gross: '26179.00',
    incomplete: false,
    byAccount: { 'acc-live': '24979.00', 'acc-left': '1200.00' },
  },
  {
    date: '2026-03-01',
    net: '26479.00',
    gross: '26479.00',
    incomplete: false,
    byAccount: { 'acc-live': '24979.00', 'acc-left': '1500.00' },
  },
];

function answer(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    window: '1y',
    category: 'livret',
    categories: ['livret'],
    netWorth: { gross: '26479.00', liabilities: '0.00', net: '26479.00' },
    pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    accounts: [],
    series: SERIES,
    stackCategories: null,
    stackAccounts: BANDS,
    // The bands add up to the curve here: the drawn points are the account figures summed.
    stackMismatch: null,
    seriesGap: null,
    seriesAssumption: null,
    change: {
      startValue: '25652',
      endValue: '26479',
      from: null,
      contributions: '0',
      abs: '827',
      invested: '25652',
      pct: 3.22,
    },
    changeGross: null,
    flowsKnown: false,
    ...overrides,
  };
}

function mount(data: DashboardData = answer()) {
  get.mockImplementation(() => Promise.resolve(data as unknown));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PerformanceRow scope={{ kind: 'category', categoryKey: 'livret' }} />
    </QueryClientProvider>,
  );
}

/**
 * react-query notifies its observers through a `setTimeout(cb, 0)`, so the render carrying
 * a resolved query is a macrotask behind the promise and `act` alone leaves the tab showing
 * what it showed before the answer.
 *
 * Two ticks and not one, which is what a single tick got wrong here about one run in three:
 * the query function resolves after a few microtask hops of its own, so the timeout this
 * helper queues can be queued *before* react-query queues its notification and fire first.
 * The second tick is queued after theirs whichever way that race went. Two ticks, never a
 * poll: a `waitFor` on a loaded machine spends an unpredictable amount of CPU on an
 * assertion that has nothing to do with the behaviour it names.
 */
const settled = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

const toggle = () => screen.queryByRole('group', { name: 'Affichage du graphique' });
const stackButton = () => screen.getByRole('button', { name: 'Composition par compte' });
const lineButton = () => screen.getByRole('button', { name: 'Courbe de la catégorie' });
const pressed = (button: HTMLElement) => button.getAttribute('aria-pressed') === 'true';

beforeEach(async () => {
  localStorage.setItem(PREF_LANG_KEY, 'fr');
  await act(() => i18n.changeLanguage('fr'));
});

afterEach(() => {
  cleanup();
  localStorage.removeItem(PREF_CATEGORY_VIEW_KEY);
  vi.clearAllMocks();
});

describe("the per-account composition on a category's page", () => {
  it('asks for the decomposition with the curve, in one request', async () => {
    mount();
    await settled();

    // One request and not two: the curve and its bands are one answer about one window,
    // and a second round trip would be a second chance for the two to disagree.
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]![0]).toContain('composition=accounts');
    expect(get.mock.calls[0]![0]).toContain('category=livret');
  });

  it("opens on the curve, and says so in the button's state", async () => {
    mount();
    await settled();

    expect(pressed(lineButton())).toBe(true);
    expect(pressed(stackButton())).toBe(false);
  });

  // A control that would do nothing is worse than none: on a category holding one account,
  // or whose other accounts never carried anything, the route answers null and there is
  // nothing to offer.
  it('offers nothing when the answer has no two bands to show', async () => {
    mount(answer({ stackAccounts: null }));
    await settled();

    expect(toggle()).toBeNull();
  });

  it('names every band by its account and its institution, never by the name alone', async () => {
    mount();
    await settled();
    fireEvent.click(stackButton());

    // Two "Livret A" in one category is ordinary; the institution is what tells them
    // apart, and a legend printing the name alone draws the same row twice.
    expect(screen.getByText('Livret A · Banque du Toucan', { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText('PEL · Banque du Martinet', { ignore: '.sr-only *' })).toBeTruthy();
  });

  // The same drawing as on the dashboard, and the same entry for its line, named with
  // the category's own word for its curve, because here the line and the bands are one
  // quantity read twice and calling it a net worth would name the wrong thing.
  it('names the line drawn over the bands by the value, and never as a net wealth', async () => {
    mount();
    await settled();
    fireEvent.click(stackButton());

    const entry = screen
      .getAllByRole('listitem')
      .find((li) => li.textContent?.startsWith('Valeur'));
    expect(entry).toBeTruthy();
    expect(entry!.textContent).toMatch(/26\s479\s€/);
    expect(screen.queryByText(/Patrimoine net/, { ignore: '.sr-only *' })).toBeNull();
  });

  it('prints the amount and the share of every band at the last drawn point', async () => {
    mount();
    await settled();
    fireEvent.click(stackButton());

    // 24 979 and 1 500 of a 26 479 total: the legend is the phone's tooltip, so what the
    // pointer would reveal at any date is printed for the one date that needs no choosing.
    expect(screen.getByText(/24\s979\s€/, { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText('94,3 %', { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText(/1\s500\s€/, { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText('5,7 %', { ignore: '.sr-only *' })).toBeTruthy();
  });

  it('says a closed account is closed, the total still counting it', async () => {
    mount();
    await settled();
    fireEvent.click(stackButton());

    expect(screen.getByText('clos', { ignore: '.sr-only *' })).toBeTruthy();
  });

  /**
   * The heart of the risk, and the one thing here that had to be invented.
   *
   * A band drawn flat for months reads as a measurement. On the total the eye can impute
   * it to nothing; inside a band called "PEL · Banque du Martinet" it is a claim about that
   * account. A closed passbook whose last stated figure was not zero keeps that figure for
   * ever, the valuer holds the last balance, by design, and no new one is coming, so
   * the band has to say so in words, not only in a dash on the drawing.
   */
  it('confesses the band resting on a figure nothing will update again', async () => {
    mount();
    await settled();
    fireEvent.click(stackButton());

    const said = screen.getByText(/compte clos\. Sa bande prolonge/, { ignore: '.sr-only *' });
    expect(said.textContent).toContain('PEL · Banque du Martinet');
    expect(said.textContent).toContain('01 mars 2026');
    expect(said.textContent).toContain('dernier montant saisi');
  });

  it('says nothing of the sort about a band resting on a measurement', async () => {
    mount({
      ...answer(),
      stackAccounts: BANDS.map((b) => ({ ...b, staleFrom: null, archived: false })),
    });
    await settled();
    fireEvent.click(stackButton());

    expect(
      screen.queryByText(/compte clos\. Sa bande prolonge/, { ignore: '.sr-only *' }),
    ).toBeNull();
    expect(screen.queryByText('clos', { ignore: '.sr-only *' })).toBeNull();
  });

  /**
   * The window chips beside it survive a reload, and a reading of the chart that forgets
   * what it was set to teaches the reader to set it again rather than to trust it.
   *
   * Under its own key, never the wealth card's: a reader can want the total's curve for
   * their wealth and the bands for their savings, and one shared key would make each of
   * those two gestures rewrite the other.
   */
  it('keeps its state beyond one mounting, under a key of its own', async () => {
    const { unmount } = mount();
    await settled();
    fireEvent.click(stackButton());
    expect(localStorage.getItem(PREF_CATEGORY_VIEW_KEY)).toBe('"stack"');
    expect(localStorage.getItem('badlen:pref:netWorthChartView')).toBeNull();
    unmount();

    mount();
    await settled();
    expect(pressed(stackButton())).toBe(true);
    expect(screen.getByText('Livret A · Banque du Toucan', { ignore: '.sr-only *' })).toBeTruthy();
  });

  /**
   * The wish outlives the answer it was made on: a stored preference is read as a wish
   * about how to read a curve and never as a fact about the curve now drawn.
   */
  it('falls back on the curve when the answer has nothing left to decompose', async () => {
    localStorage.setItem(PREF_CATEGORY_VIEW_KEY, '"stack"');
    mount(answer({ stackAccounts: null }));
    await settled();

    expect(toggle()).toBeNull();
    expect(screen.queryByText('Livret A · Banque du Toucan', { ignore: '.sr-only *' })).toBeNull();
  });

  it('gives the curve back as soon as the reader asks for it again', async () => {
    localStorage.setItem(PREF_CATEGORY_VIEW_KEY, '"stack"');
    mount();
    await settled();
    expect(screen.getByText('Livret A · Banque du Toucan', { ignore: '.sr-only *' })).toBeTruthy();

    fireEvent.click(lineButton());
    expect(pressed(lineButton())).toBe(true);
    expect(screen.queryByText('Livret A · Banque du Toucan', { ignore: '.sr-only *' })).toBeNull();
  });

  /**
   * The one thing a stack may not do in silence: fail to add up to the figure above it.
   *
   * The bands are recomputed from the balances and the prices while the curve is read off
   * the stored points, whose breakdown stops at the category. Where the two sources do not
   * reach equally far back, the seeded savings category is the measured case, three years
   * of typed figures under a sixteen-year modelled curve, the top of the stack parts
   * company with the line over it, and the reader has to be told which drawing they are
   * looking at rather than left to measure the gap by eye.
   */
  it('says the bands do not add up to the curve, with the gap and its reach', async () => {
    mount(answer({ stackMismatch: { points: 308, of: 309, worstEur: '14983.48' } }));
    await settled();
    fireEvent.click(stackButton());

    const said = screen.getByText(/Les bandes ne correspondent pas à la courbe/, {
      ignore: '.sr-only *',
    });
    // A tolerant space: `formatEur` groups thousands with a narrow no-break space, which is
    // not the one this file is typed with.
    expect(said.textContent).toMatch(/14\s983\s€/);
    expect(said.textContent).toContain('308 des 309 points');
    // Why the two sources part company is behind the mark beside the sentence.
    expect(screen.getByLabelText(/la décomposition est incomplète/)).toBeTruthy();
  });

  it('says nothing when the bands do add up to the curve', async () => {
    mount();
    await settled();
    fireEvent.click(stackButton());

    expect(
      screen.queryByText(/ne correspondent pas à la courbe/, { ignore: '.sr-only *' }),
    ).toBeNull();
  });

  it('folds the rest under a name that says how many accounts it hides', async () => {
    mount(
      answer({
        stackAccounts: [
          ...BANDS,
          {
            key: 'autres',
            name: null,
            institution: null,
            accounts: 4,
            archived: false,
            staleFrom: null,
          },
        ],
      }),
    );
    await settled();
    fireEvent.click(stackButton());

    // Past ten bands the API folds the smallest into one, and the legend has to name it
    // for what it is rather than leaving a nameless mass on the drawing.
    expect(screen.getByText('Autres (4 comptes)', { ignore: '.sr-only *' })).toBeTruthy();
  });
});

/**
 * The two reservations the curve of this tab carries, held where the tab draws them.
 *
 * A payload field nobody renders is a field that does not exist, and this is the failure
 * already met on this codebase: a block arriving for a night and quietly dropped because
 * the page never showed it. Reading the sources for the tag's name does not catch it,
 * since commenting the tag out leaves the name in the file and every test green.
 */
describe('what the tab says about the curve it draws', () => {
  it('shows the points taken while a line had no price', async () => {
    mount(
      answer({
        seriesGap: { incompletePoints: 3, firstDate: '2026-01-01', lastDate: '2026-03-01' },
      }),
    );
    await settled();

    const said = screen.getAllByRole('status').map((n) => n.textContent);
    expect(said.join(' ')).toContain('3 points');
    expect(said.join(' ')).toContain('sous-évalués');
  });

  it('shows the stretch of the history that was rebuilt', async () => {
    mount(
      answer({
        seriesAssumption: { assumedPoints: 12, firstDate: '2025-01-31', lastDate: '2025-12-31' },
      }),
    );
    await settled();

    const said = screen.getAllByRole('status').map((n) => n.textContent);
    expect(said.join(' ')).toContain('12 points reconstitués');
  });

  it('says neither when the curve carries no reservation', async () => {
    mount();
    await settled();

    const said = screen.queryAllByRole('status').map((n) => n.textContent ?? '');
    expect(said.some((s) => s.includes('sous-évalu'))).toBe(false);
    expect(said.some((s) => s.includes('reconstitu'))).toBe(false);
  });
});
