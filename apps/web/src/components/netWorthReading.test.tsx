import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DashboardData } from './NetWorthOverviewCard';
import { installLocalStorage } from '../test/localStorage';
import { stubElementRect } from '../test/rect';
import { overWindow } from '../lib/period';

/**
 * What the reader is told the wealth curve is.
 *
 * The two readings are one subtraction apart and each is named after the other with a
 * different adjective, so a pair of labels left the reader with no way of knowing what
 * had been taken off the figure in front of them. The answer tried first was to draw
 * both curves at once, the unchosen one faint, so that pressing the control visibly
 * moved the bold one. It cost the card a second curve, a second legend row and a gap to
 * interpret, on an estate where the header already said what the debts were.
 *
 * So there is one curve again, and the control carries the definitions instead: a
 * reading that does not move is legible as long as the reader can read what they chose.
 * What is held here is that menu, and the crossing between it and the filter beside it,
 * which is where the pair was quietly answering with the wrong quantity.
 */

installLocalStorage();

const { NetWorthOverviewCard } = await import('./NetWorthOverviewCard');
const { readingsOf } = await import('./NetWorthChartCard');
const { PREF_LANG_KEY } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

// recharts draws nothing into a box jsdom gives no width, and one of these tests counts
// the curves that were painted.
stubElementRect(640, 288);

/** The sentence comes from i18next and the amounts from the stored preference. */
async function speak(locale: 'fr' | 'en') {
  localStorage.setItem(PREF_LANG_KEY, locale);
  await i18n.changeLanguage(locale);
}

const CHANGE = {
  startValue: '220000',
  endValue: '232000',
  from: null,
  contributions: '0',
  invested: '220000',
  abs: '12000',
  pct: 5.45,
};

/** Half a year of a wealth of 242 000 € carrying a 10 000 € loan. */
const WHOLE: DashboardData = {
  window: '1y',
  category: 'all',
  categories: null,
  netWorth: { gross: '242000.00', liabilities: '10000.00', net: '232000.00' },
  pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
  accounts: [],
  series: [
    { date: '2026-01-01', net: '220000.00', gross: '230000.00', incomplete: false },
    { date: '2026-07-01', net: '232000.00', gross: '242000.00', incomplete: false },
  ],
  stackCategories: null,
  stackAccounts: null,
  stackMismatch: null,
  seriesGap: null,
  seriesAssumption: null,
  change: CHANGE,
  changeGross: { ...CHANGE, startValue: '230000', endValue: '242000', invested: '230000' },
  flowsKnown: true,
};

/**
 * Two asset categories ticked. The debts are a category of their own and the filter has
 * put it outside the drawing, so the route's two columns are one figure: there is
 * nothing left for a net reading to subtract.
 */
const ASSETS_ONLY: DashboardData = {
  ...WHOLE,
  category: 'investissement,livret',
  categories: ['investissement', 'livret'],
  netWorth: { gross: '190000.00', liabilities: '0.00', net: '190000.00' },
  series: [
    { date: '2026-01-01', net: '180000.00', gross: '180000.00', incomplete: false },
    { date: '2026-07-01', net: '190000.00', gross: '190000.00', incomplete: false },
  ],
};

/** The same selection, with what each day was made of: the stack the two ticks impose. */
const STACKED_ASSETS: DashboardData = {
  ...ASSETS_ONLY,
  stackCategories: ['livret', 'investissement'],
  series: ASSETS_ONLY.series.map((s, i) => ({
    ...s,
    byCat:
      i === 0
        ? { livret: '60000.00', investissement: '120000.00' }
        : { livret: '62000.00', investissement: '128000.00' },
  })),
};

/**
 * The loans ticked alone. The route keeps the positive side only, so every point's gross
 * is a zero and a gross reading of this would be a flat line at nought under a heading
 * naming a wealth.
 */
const DEBTS_ONLY: DashboardData = {
  ...WHOLE,
  category: 'passif',
  categories: ['passif'],
  netWorth: { gross: '0.00', liabilities: '10000.00', net: '-10000.00' },
  series: [
    { date: '2026-01-01', net: '-12000.00', gross: '0.00', incomplete: false },
    { date: '2026-07-01', net: '-10000.00', gross: '0.00', incomplete: false },
  ],
  changeGross: null,
};

const block = (data: DashboardData) => (
  <NetWorthOverviewCard
    data={data}
    period={overWindow('1y')}
    onPeriodChange={() => {}}
    chartHeightClass="h-72"
  />
);
const card = (data: DashboardData) => render(block(data));

/** The menu's trigger, which is the card's own heading and reads the chosen reading. */
const trigger = () => screen.getByRole('button', { name: /^(Patrimoine|Net worth|Gross worth)/ });
const openMenu = () => fireEvent.click(trigger());
const entry = (name: string) =>
  within(screen.getByRole('listbox')).getByRole('option', { name: new RegExp(`^${name}`) });

describe('the wealth reading: a menu that says what it is showing', () => {
  beforeAll(async () => {
    await speak('fr');
  });
  afterEach(cleanup);

  it('writes a definition under each of the two names', () => {
    card(WHOLE);
    openMenu();
    const list = within(screen.getByRole('listbox'));
    expect(list.getByText('Ce que vous possédez, moins ce que vous devez.')).toBeTruthy();
    expect(list.getByText('Le total de ce que vous possédez, dettes non déduites.')).toBeTruthy();
  });

  it('offers both readings of a wealth that carries a debt', () => {
    card(WHOLE);
    expect(trigger().textContent).toContain('Patrimoine net');
    openMenu();
    expect(entry('Patrimoine net').getAttribute('aria-disabled')).toBeNull();
    expect(entry('Patrimoine brut').getAttribute('aria-disabled')).toBeNull();
  });

  /**
   * The contradiction the pair of labels was showing: the reader has filtered the debts
   * out of the drawing, and the entry offering to subtract them offered a subtraction the
   * filter had already forbidden. What it answered with was the gross figure under the
   * other name.
   */
  it('refuses the net reading of a selection that holds no debt', () => {
    card(ASSETS_ONLY);
    expect(trigger().textContent).toContain('Patrimoine brut');
    openMenu();
    const net = entry('Patrimoine net');
    expect(net.getAttribute('aria-disabled')).toBe('true');
    expect(net.textContent).toContain('Aucune dette parmi ce qui est affiché');
  });

  it('does nothing at all when the refused entry is pressed', () => {
    card(ASSETS_ONLY);
    openMenu();
    fireEvent.click(entry('Patrimoine net'));
    expect(trigger().textContent).toContain('Patrimoine brut');
  });

  // A shut menu says nothing, and the reader who ticked two boxes and found the heading
  // changed word under them is owed the reason without having to open anything.
  it('says on the card itself why the reading changed under the reader', () => {
    card(ASSETS_ONLY);
    expect(screen.getByText(/^Aucune dette parmi ce qui est affiché/)).toBeTruthy();
  });

  it('stays silent where the reader got the reading they picked', () => {
    card(WHOLE);
    expect(screen.queryByText(/^Aucun(e dette| actif) parmi ce qui est affiché/)).toBeNull();
  });

  it('refuses the gross reading of a selection that is nothing but debts', () => {
    card(DEBTS_ONLY);
    expect(trigger().textContent).toContain('Patrimoine net');
    openMenu();
    const gross = entry('Patrimoine brut');
    expect(gross.getAttribute('aria-disabled')).toBe('true');
    expect(gross.textContent).toContain('Aucun actif parmi ce qui est affiché');
  });

  // The filter decides the drawing for as long as it lasts and never the choice behind
  // it, which is the rule the line/stack pair one level down is already built on.
  it('gives the reader their own reading back when the filter goes', () => {
    const view = card(ASSETS_ONLY);
    expect(trigger().textContent).toContain('Patrimoine brut');
    view.rerender(block(WHOLE));
    expect(trigger().textContent).toContain('Patrimoine net');
  });

  it('keeps a reading the reader picked for themselves, figure included', () => {
    card(WHOLE);
    openMenu();
    fireEvent.click(entry('Patrimoine brut'));
    expect(trigger().textContent).toContain('Patrimoine brut');
    // Twice on screen: the headline stacks an invisible copy of itself to hold the width.
    expect(screen.getAllByText('242 000,00 €').length).toBe(2);
  });

  /**
   * The same crossing in the other view. Ticking two categories imposes the composition,
   * and the curve laid over the bands is the one the menu names: before this, a stack
   * imposed by two asset categories drew a curve called net that was the top of its own
   * bands, the debts being outside the drawing.
   */
  it('does not let an imposed stack carry a net curve with nothing to subtract', () => {
    card(STACKED_ASSETS);
    expect(trigger().textContent).toContain('Patrimoine brut');
    // The trigger, and the legend row naming the line drawn over the bands.
    expect(screen.getAllByText('Patrimoine brut').length).toBeGreaterThan(1);
  });

  it('writes the definitions in English for a reader reading in English', async () => {
    await speak('en');
    try {
      card(WHOLE);
      fireEvent.click(screen.getByRole('button', { name: 'Net worth, Curve shown' }));
      const list = within(screen.getByRole('listbox'));
      expect(list.getByText('What you own, less what you owe.')).toBeTruthy();
      expect(list.getByText('Everything you own, before any debt is taken off.')).toBeTruthy();
    } finally {
      await speak('fr');
    }
  });
});

describe('the wealth reading: one curve on the drawing', () => {
  beforeAll(async () => {
    await speak('fr');
  });
  afterEach(cleanup);

  /**
   * Every curve the chart actually painted. The outage overlay is in the markup at every
   * point and carries an empty path on a history with nothing to confess, so what is
   * counted is the paths with something in them.
   */
  const painted = () =>
    [...document.querySelectorAll('path.recharts-area-curve, path.recharts-line-curve')]
      .map((p) => p.getAttribute('d') ?? '')
      .filter((d) => d !== '');

  it('draws the chosen reading and nothing beside it', () => {
    card(WHOLE);
    expect(painted().length).toBe(1);
  });

  it('draws one curve under the other reading too', () => {
    card(WHOLE);
    openMenu();
    fireEvent.click(entry('Patrimoine brut'));
    expect(painted().length).toBe(1);
  });
});

/**
 * The rule itself, away from the drawing. `net` is a claim about debts and `gross` a
 * claim about what is owned, so each may only be offered where what it speaks of is
 * inside the picture.
 */
describe('readingsOf: which readings a selection leaves standing', () => {
  const shown = (over: Partial<{ assets: boolean; debts: boolean; filtered: boolean }> = {}) => ({
    assets: true,
    debts: true,
    filtered: false,
    ...over,
  });

  // Nothing is filtered out of the whole wealth, so "less what you owe" is a true
  // sentence for a reader who owes nothing, and the product opens on it.
  it('offers the net reading of the whole wealth, debt or no debt', () => {
    expect(readingsOf('net', shown({ debts: false }))).toEqual({
      reading: 'net',
      readings: { net: true, gross: true, forced: false },
    });
  });

  it('refuses it under a filter holding no debt, and falls back to the gross', () => {
    expect(readingsOf('net', shown({ debts: false, filtered: true }))).toEqual({
      reading: 'gross',
      readings: { net: false, gross: true, forced: true },
    });
  });

  it('refuses the gross of a selection holding nothing owned', () => {
    expect(readingsOf('gross', shown({ assets: false, filtered: true }))).toEqual({
      reading: 'net',
      readings: { net: true, gross: false, forced: true },
    });
  });

  // A menu that refuses its every entry is a control nobody can leave, and the two
  // readings of nothing are one zero.
  it('offers both to a selection that holds nothing at all', () => {
    expect(readingsOf('net', { assets: false, debts: false, filtered: true })).toEqual({
      reading: 'net',
      readings: { net: true, gross: true, forced: false },
    });
  });

  it('forces nothing where the pick the reader made stands', () => {
    expect(readingsOf('gross', shown({ filtered: true })).readings.forced).toBe(false);
  });
});
