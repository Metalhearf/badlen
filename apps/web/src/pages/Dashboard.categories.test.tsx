import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DashboardData } from '../components/NetWorthOverviewCard';
import { installLocalStorage } from '../test/localStorage';
import { overWindow } from '../lib/period';

installLocalStorage();

const { categoryParam, PREF_DASHBOARD_CATEGORIES_KEY } = await import('./Dashboard');
const { MultiSelect } = await import('../components/ui');
const { categoryOptions } = await import('../lib/wealthScreen');
const { ACCOUNT_CATEGORIES } = await import('@badlen/shared');
const { NetWorthOverviewCard } = await import('../components/NetWorthOverviewCard');
const { PREF_NW_VIEW_KEY, PREF_NW_VIEW_OVERRIDE_KEY } =
  await import('../components/NetWorthChartCard');
const { PREF_LANG_KEY } = await import('../lib/preferences');
const { usePersistentState } = await import('../lib/usePersistentState');
const i18n = (await import('../i18n')).default;

/**
 * The wealth filter, now that it takes more than one answer.
 *
 * Three cases have to be right and the third is the one that was never there: nothing
 * ticked, one box, several. What is asserted is the behaviour and not the drawing,
 * what the screen asks the route for, what it keeps across a reload, and what the card
 * says of a figure it cannot fully account for, because the bands themselves are
 * drawn by recharts into a box jsdom gives no width.
 */
describe('the category filter: what is asked of the route', () => {
  // Nothing ticked is every category, and it is a decision rather than a fallback: the
  // alternative is a reader who unticks their last box and loses the page.
  it('asks for everything when nothing is ticked', () => {
    expect(categoryParam([])).toBe('all');
  });

  it('asks for one category exactly as a single-choice filter would', () => {
    expect(categoryParam(['livret'])).toBe('livret');
  });

  // One set, one request: two readers who ticked the same two boxes in a different
  // order share a cache entry instead of asking the same question twice.
  it('asks for a sorted set, whatever the order of the clicks', () => {
    expect(categoryParam(['livret', 'crypto'])).toBe('crypto,livret');
    expect(categoryParam(['crypto', 'livret'])).toBe('crypto,livret');
  });
});

/**
 * What the filter offers, and in what order.
 *
 * Written out by hand in the page, the list left a reader holding a property, a share of
 * paper real estate, an object or a loan with no box of their own, and so no way to read
 * their curve on that category. It is derived now, and its order is the shared one.
 */
describe('the category filter: what it offers', () => {
  it('offers every category, from the commonest to the rarest', async () => {
    await i18n.changeLanguage('fr');
    expect(categoryOptions().map((o) => o.label)).toEqual([
      'Comptes courants',
      'Livrets',
      'Actions & fonds',
      'Immobilier',
      'Crypto',
      'Pierre-papier',
      'Crowdlending',
      'Objets & collections',
      'Prêts / passifs',
      'Autre',
    ]);
  });

  /* The values are the words the route expects, and not the words the reader reads. */
  it('names every box by the category the route knows', () => {
    expect(categoryOptions().map((o) => o.value)).toEqual([...ACCOUNT_CATEGORIES]);
  });
});

describe('the category filter: the checkbox picker', () => {
  const OPTIONS = [
    { value: 'livret', label: 'Livrets' },
    { value: 'crypto', label: 'Crypto' },
    { value: 'courant', label: 'Comptes courants' },
  ];

  function Harness() {
    const [picked, setPicked] = usePersistentState<string[]>(PREF_DASHBOARD_CATEGORIES_KEY, []);
    return (
      <MultiSelect
        value={picked}
        onChange={setPicked}
        options={OPTIONS}
        ariaLabel="Catégories affichées"
        emptyLabel="Toutes les catégories"
        summarize={(p) => `Catégories affichées\u202f: ${p.map((o) => o.label).join(', ')}`}
      />
    );
  }

  const trigger = () => screen.getByRole('button', { name: /^Catégories affichées/ });
  const open = () => fireEvent.click(trigger());
  const tick = (label: string) =>
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: label }));

  afterEach(() => {
    cleanup();
    localStorage.removeItem(PREF_DASHBOARD_CATEGORIES_KEY);
  });

  it('accumulates the boxes rather than replacing the previous choice', () => {
    render(<Harness />);
    open();
    tick('Livrets');
    tick('Crypto');
    // The list is still open on purpose: a set is built one box at a time, and a popover
    // that shut on the first click would cost one reopening per category.
    expect(JSON.parse(localStorage.getItem(PREF_DASHBOARD_CATEGORIES_KEY)!)).toEqual([
      'livret',
      'crypto',
    ]);
  });

  // The trigger shows no words, so what is ticked reaches a reader who cannot see the
  // badge through the accessible name alone. A button that stayed "Catégories affichées"
  // while two of them were ticked would be the trap this control is one click from.
  it('gives the choice back on a reload, without asking for it again', () => {
    localStorage.setItem(PREF_DASHBOARD_CATEGORIES_KEY, JSON.stringify(['livret', 'crypto']));
    render(<Harness />);
    expect(trigger().getAttribute('aria-label')).toBe(
      'Catégories affichées\u202f: Livrets, Crypto',
    );
    // The same sentence to a mouse, which has no other way to ask what this button is.
    expect(trigger().getAttribute('title')).toBe('Catégories affichées\u202f: Livrets, Crypto');
    // And the count, which is all the eye gets.
    expect(trigger().textContent).toBe('2');
    expect(trigger().querySelector('svg')).toBeTruthy();
  });

  it('says nothing but its own name, and shows no count, when nothing is ticked', () => {
    render(<Harness />);
    expect(trigger().getAttribute('aria-label')).toBe('Catégories affichées');
    expect(trigger().textContent).toBe('');
    expect(trigger().querySelector('svg')).toBeTruthy();
  });

  it('falls back to every category when the last box is unticked', () => {
    localStorage.setItem(PREF_DASHBOARD_CATEGORIES_KEY, JSON.stringify(['livret']));
    render(<Harness />);
    open();
    tick('Livrets');
    expect(JSON.parse(localStorage.getItem(PREF_DASHBOARD_CATEGORIES_KEY)!)).toEqual([]);
    expect(trigger().getAttribute('aria-label')).toBe('Catégories affichées');
    expect(trigger().textContent).toBe('');
  });

  // The popover itself, unchanged by the trigger losing its words: a set is built one
  // box at a time, so the list stays open on a click and Escape is what closes it.
  it('opens on a click, stays open on a tick, and closes on Escape', () => {
    render(<Harness />);
    open();
    tick('Livrets');
    expect(screen.queryByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  // The first entry is one of the answers and not a "clear" link: ticking nothing and
  // pressing it are the same request, which is why it carries the empty state.
  it('offers the way back to every category at the head of the list', () => {
    localStorage.setItem(PREF_DASHBOARD_CATEGORIES_KEY, JSON.stringify(['livret', 'crypto']));
    render(<Harness />);
    open();
    tick('Toutes les catégories');
    expect(JSON.parse(localStorage.getItem(PREF_DASHBOARD_CATEGORIES_KEY)!)).toEqual([]);
  });
});

/** A dashboard answer for a two-category filter, in the shape the route sends it. */
function subset(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    window: '1y',
    category: 'crypto,livret',
    categories: ['crypto', 'livret'],
    netWorth: { gross: '55000.00', liabilities: '0.00', net: '55000.00' },
    pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    accounts: [],
    series: [
      {
        date: '2026-01-01',
        net: '40000.00',
        gross: '40000.00',
        incomplete: false,
        byCat: { livret: '30000.00', crypto: '10000.00' },
      },
      {
        date: '2026-08-06',
        net: '55000.00',
        gross: '55000.00',
        incomplete: false,
        byCat: { livret: '35000.00', crypto: '20000.00' },
      },
    ],
    stackCategories: ['livret', 'crypto'],
    // The dashboard never asks for the per-account decomposition: it decomposes a whole
    // wealth, and the route answers null unless a screen asks (`composition=accounts`).
    stackAccounts: null,
    stackMismatch: null,
    seriesGap: null,
    seriesAssumption: null,
    change: {
      startValue: '40000',
      endValue: '55000',
      from: null,
      contributions: '0',
      abs: '15000',
      invested: '40000',
      pct: 37.5,
    },
    /* The same figures, because this set holds no debt and the route's two columns are
       therefore one: `sumOfCategories` sums the ticked categories, so net and gross part
       company only where one of them carries something negative. The card reads the set
       as having nothing to subtract and shows it gross (`readingsOf`), which is the pair
       of figures below. */
    changeGross: {
      startValue: '40000',
      endValue: '55000',
      from: null,
      contributions: '0',
      abs: '15000',
      invested: '40000',
      pct: 37.5,
    },
    flowsKnown: false,
    ...overrides,
  };
}

describe('the card under a filter: what it shows and what it withholds', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  const card = (data: DashboardData) =>
    render(
      <NetWorthOverviewCard
        data={data}
        period={overWindow('1y')}
        onPeriodChange={() => {}}
        chartHeightClass="h-72"
      />,
    );

  it('shows the value of the subset, which is the sum of its categories', () => {
    card(subset());
    // 35 000 + 20 000, and not the wealth around it. Twice on screen, because the
    // headline stacks an invisible copy of itself to hold the cell's width.
    expect(screen.getAllByText('55 000,00 €').length).toBe(2);
    // The pill is measured on that same curve: 55 000 - 40 000 over 40 000.
    expect(screen.getByText('+15 000,00 €')).toBeTruthy();
    // Signed, and the sign is written out rather than left to a caret: `SignedFigure`
    // rule 1, so this pill reads the same as the one on the Performance tab and the two
    // in the assets table.
    expect(screen.getByText('+37,50 %')).toBeTruthy();
  });

  /**
   * The two reservations the dashboard curve carries. A field the card receives and never
   * draws is a field that does not exist, which is the failure already met here: a block
   * arriving for a night and quietly dropped. Held by what the card renders, since the
   * source-reading version of this passed with the tag commented out.
   */
  it('shows the points taken while a line had no price', () => {
    card(
      subset({
        seriesGap: { incompletePoints: 2, firstDate: '2026-01-01', lastDate: '2026-08-06' },
      }),
    );
    expect(
      screen
        .getAllByRole('status')
        .map((n) => n.textContent ?? '')
        .join(' '),
    ).toContain('sous-évalués');
  });

  it('shows the stretch of the history that was rebuilt', () => {
    card(
      subset({
        seriesAssumption: { assumedPoints: 7, firstDate: '2025-01-31', lastDate: '2025-07-31' },
      }),
    );
    expect(
      screen
        .getAllByRole('status')
        .map((n) => n.textContent ?? '')
        .join(' '),
    ).toContain('7 points reconstitués');
  });

  it('offers the decomposition of the subset, into its own categories', () => {
    card(subset());
    expect(screen.getByRole('group', { name: 'Lecture du graphique' })).toBeTruthy();
  });

  // What the product cannot say of a pot mixing dated flows with typed balances. The
  // figures stay, the value really did move by that much, but the card says what
  // they are, rather than letting the pill be read as a return.
  it('says the contributions are inside when the set does not date them', () => {
    card(subset());
    expect(screen.getByText(/la variation les comprend/)).toBeTruthy();
  });

  it('says nothing of the sort of the whole wealth, where transfers are internal', () => {
    card(subset({ categories: null, category: 'all' }));
    expect(screen.queryByText(/la variation les comprend/)).toBeNull();
  });

  it('says nothing of the sort of a set whose every category dates its movements', () => {
    card(subset({ categories: ['crypto', 'investissement'], flowsKnown: true }));
    expect(screen.queryByText(/la variation les comprend/)).toBeNull();
  });

  // The chip above says a year; the answer says it measured from 17 August. Which of
  // the two the label names is the whole of what the reader has to go on.
  it('names the day the answer measures from, rather than the chip it cannot fill', () => {
    const data = subset();
    // On both readings, because the day comes from the dates the answer covers and not
    // from either column: the route measures the two over one window.
    const from = '2026-08-17';
    card({
      ...data,
      change: { ...data.change!, from },
      changeGross: { ...data.changeGross!, from },
    });
    expect(screen.getByText(/^Variation depuis le /).textContent).toMatch(/17.*2026/);
    expect(screen.queryByText('Variation sur la période')).toBeNull();
  });

  it('names no day when the answer covers the chip', () => {
    card(subset());
    expect(screen.getByText('Variation sur la période').className).toBe('sr-only');
  });
});

/**
 * The wiring, which is what makes the two pages drawing this block behave identically:
 * the imposition is read off the answer (`categories` and `category`), so neither page
 * says anything about it and a page with no filter cannot get it wrong. The rule itself
 * what it must not overwrite, and what a hand does to it, is proved one level down
 * in `NetWorthChartCard.stack.test.tsx`; asserted here is only that the block hands the
 * selection over, and hands nothing over when there is no selection.
 */
describe('the card under a filter: what the selection decides about the drawing', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  afterEach(() => {
    cleanup();
    localStorage.removeItem(PREF_NW_VIEW_KEY);
    localStorage.removeItem(PREF_NW_VIEW_OVERRIDE_KEY);
  });

  const card = (data: DashboardData) =>
    render(
      <NetWorthOverviewCard
        data={data}
        period={overWindow('1y')}
        onPeriodChange={() => {}}
        chartHeightClass="h-72"
      />,
    );
  const stackPressed = () =>
    screen
      .getByRole('button', { name: 'Composition par catégorie' })
      .getAttribute('aria-pressed') === 'true';

  it('opens on the composition when two categories are ticked', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    card(subset());
    expect(stackPressed()).toBe(true);
  });

  // The whole wealth is not a request to see anything apart, and neither is one
  // category: both hand the reader back their own reading. This is also the wealth
  // screen's case exactly, which draws the same block and passes no filter at all.
  it('gives the chosen view back for the whole wealth', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    card(subset({ categories: null, category: 'all' }));
    expect(stackPressed()).toBe(false);
  });

  it('gives the chosen view back for a single category', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    card(subset({ categories: ['livret'], category: 'livret' }));
    expect(stackPressed()).toBe(false);
  });
});
