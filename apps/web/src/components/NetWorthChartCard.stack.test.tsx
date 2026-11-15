import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { overWindow } from '../lib/period';

installLocalStorage();

const { NetWorthChartCard, PREF_NW_VIEW_KEY, PREF_NW_VIEW_OVERRIDE_KEY } =
  await import('./NetWorthChartCard');
const { PREF_LANG_KEY } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

/**
 * Two dates of a wealth made of three categories, one of which is the reader's
 * property and three quarters of the whole. The bands themselves are drawn by
 * recharts into a box jsdom gives no width, so what is asserted here is what the card
 * writes in HTML: the control, its state, and the figures printed under the drawing.
 */
const POINTS = [
  {
    date: '2026-07-01',
    value: 200000,
    incomplete: false,
    byCat: { immobilier: 280000, investissement: 60000, courant: 2000 },
  },
  {
    date: '2026-08-01',
    value: 218669.67,
    incomplete: false,
    byCat: { immobilier: 285000, investissement: 61569.33, courant: 2500 },
  },
];

/**
 * `selectedCategories` is the filter as the answer reports it: what the reader ticked,
 * or null for the whole wealth. Null is the default here, so every test written before
 * the selection had a say still describes a curve nothing is deciding for.
 */
function card(
  stackCategories: string[] | null,
  selectedCategories: string[] | null = null,
  mode: 'net' | 'gross' = 'net',
) {
  return (
    <NetWorthChartCard
      mode={mode}
      onModeChange={() => {}}
      netWorthValue="218669.67"
      changeAbs={9573.03}
      changePct={12.3714}
      period={overWindow('1y')}
      chartData={POINTS}
      stackCategories={stackCategories}
      selectedCategories={selectedCategories}
      gradientId="t"
      chartHeightClass="h-72"
    />
  );
}

const toggle = () => screen.queryByRole('group', { name: 'Affichage du graphique' });
const stackButton = () => screen.getByRole('button', { name: 'Composition par catégorie' });
const lineButton = () => screen.getByRole('button', { name: 'Courbe du total' });
const pressed = (button: HTMLElement) => button.getAttribute('aria-pressed') === 'true';
/** The three categories of `POINTS`, as the dashboard filter would ask for them. */
const THREE = ['courant', 'investissement', 'immobilier'];

describe('NetWorthChartCard: the curve / composition toggle', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  afterEach(() => {
    cleanup();
    localStorage.removeItem(PREF_NW_VIEW_KEY);
    localStorage.removeItem(PREF_NW_VIEW_OVERRIDE_KEY);
  });

  // A control that would do nothing is worse than no control: the two cases where the
  // answer carries no decomposition are the two where it must not be on screen.
  it('offers nothing to decompose when the curve is already one category', () => {
    render(card(null));
    expect(toggle()).toBeNull();
  });

  it('offers nothing either for a wealth made of one category', () => {
    render(card(['courant']));
    expect(toggle()).toBeNull();
  });

  // The stack's tightened axis squeezes its bottom band, so the wealth opens on the line,
  // the first button of the pair.
  it("opens on the line, and says so in the button's state", () => {
    render(card(['courant', 'investissement', 'immobilier']));
    expect(pressed(lineButton())).toBe(true);
    expect(pressed(stackButton())).toBe(false);
    expect(screen.queryByText('Immobilier', { ignore: '.sr-only *' })).toBeNull();
  });

  it('puts the line on the first button', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    const buttons = within(toggle()!).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Courbe du total',
      'Composition par catégorie',
    ]);
  });

  it('keeps the composition for the reader who chose it', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"');
    render(card(['courant', 'investissement', 'immobilier']));
    expect(pressed(stackButton())).toBe(true);
  });

  /**
   * The legend is the phone's tooltip: a thumb has no hover, so what the pointer
   * would reveal at any date is printed for the latest one. Every band is named, with
   * its amount and its share of the gross wealth the bands add up to (349 069,33).
   */
  it('names every band, its amount and its share, under the drawing', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    fireEvent.click(stackButton());

    expect(screen.getByText('Immobilier', { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText(/285\s000\s€/, { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText('81,6 %', { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText('Comptes courants', { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText('0,7 %', { ignore: '.sr-only *' })).toBeTruthy();
  });

  it('draws the real estate net of the loans linked to it, and says what it took off', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"');
    const secured = POINTS.map((p, i) => ({ ...p, secured: [128000, 130000][i] }));
    render(
      <NetWorthChartCard
        mode="net"
        onModeChange={() => {}}
        netWorthValue="218669.67"
        changeAbs={9573.03}
        changePct={12.3714}
        period={overWindow('1y')}
        chartData={secured}
        stackCategories={THREE}
        gradientId="t"
        chartHeightClass="h-72"
      />,
    );

    expect(
      screen.getByText('Immobilier net, SCPI comprises', { ignore: '.sr-only *' }),
    ).toBeTruthy();
    expect(screen.queryByText('Immobilier', { ignore: '.sr-only *' })).toBeNull();
    // 155 000 of the 219 069,33 the net bands add up to.
    expect(screen.getByText(/^155\s000\s€$/, { ignore: '.sr-only *' })).toBeTruthy();
    expect(screen.getByText('70,8 %', { ignore: '.sr-only *' })).toBeTruthy();
    expect(
      screen.getByText(
        /Valeur des biens et des SCPI 285\s000\s€, moins 130\s000\s€ de capital restant dû/,
      ),
    ).toBeTruthy();
  });

  it('drops the net line once the stack top is the net worth all along', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"');
    // Every debt is a linked loan: the top edge already is the net, so a line on it and a
    // legend row for it would only repeat the header.
    const secured = POINTS.map((p) => ({
      ...p,
      secured: Object.values(p.byCat).reduce((a, v) => a + v, 0) - p.value,
    }));
    render(
      <NetWorthChartCard
        mode="net"
        onModeChange={() => {}}
        netWorthValue="218669.67"
        changeAbs={9573.03}
        changePct={12.3714}
        period={overWindow('1y')}
        chartData={secured}
        stackCategories={THREE}
        gradientId="t"
        chartHeightClass="h-72"
      />,
    );

    expect(
      screen.getByText('Immobilier net, SCPI comprises', { ignore: '.sr-only *' }),
    ).toBeTruthy();
    expect(screen.getAllByText('Patrimoine net', { ignore: '.sr-only *' })).toHaveLength(1);
  });

  /**
   * The curve drawn over the bands is the one the header is set to. On the gross side it
   * rides the top of the stack; on the net side it runs below it by the debts, and it was
   * read there as a line the legend never mentioned. So it is named, in both
   * readings, with the header's own words, beside the figure it ends on.
   */
  it.each([
    ['net', 'Patrimoine net'],
    ['gross', 'Patrimoine brut'],
  ] as const)('nomme la courbe tracee sur les bandes, en lecture %s', (mode, label) => {
    render(card(THREE, null, mode));
    fireEvent.click(stackButton());

    const entry = screen.getAllByRole('listitem').find((li) => li.textContent?.startsWith(label));
    expect(entry).toBeTruthy();
    expect(entry!.textContent).toMatch(/218\s670\s€/);
  });

  // The window chips beside it survive a reload; a reading of the chart that forgets
  // what it was set to teaches the reader to set it again rather than to trust it.
  it('keeps its state beyond one mounting', () => {
    const { unmount } = render(card(['courant', 'investissement', 'immobilier']));
    fireEvent.click(stackButton());
    expect(localStorage.getItem(PREF_NW_VIEW_KEY)).toBe('"stack"');
    unmount();

    render(card(['courant', 'investissement', 'immobilier']));
    expect(stackButton().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Immobilier', { ignore: '.sr-only *' })).toBeTruthy();
  });

  /**
   * The wish outlives the answer it was made on. A reader who last asked for the
   * composition and then filters the curve down to one category must get the curve,
   * not an empty stack, and must get the composition back when the filter is lifted.
   */
  it('falls back on the curve when the answer has nothing left to decompose', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"');
    render(card(null));

    expect(toggle()).toBeNull();
    expect(screen.queryByText('Immobilier', { ignore: '.sr-only *' })).toBeNull();
  });

  /**
   * Ticking a second category is asking to see the two apart, and one added-up curve
   * does not answer that. So the selection brings the composition, whatever reading the
   * reader had stored beside it.
   */
  it('imposes the composition as soon as the selection carries two categories', () => {
    render(card(THREE, ['courant', 'livret']));

    expect(pressed(stackButton())).toBe(true);
    expect(screen.getByText('Immobilier', { ignore: '.sr-only *' })).toBeTruthy();
  });

  /**
   * And brings it without taking anything: the reader never asked for the bands, so
   * nothing about the bands may be written down as their preference. This is the whole
   * point of the two keys, and the assertion is the stored value rather than the screen.
   */
  it("does not rewrite the reader's choice by imposing on it", () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    render(card(THREE, ['courant', 'livret']));

    expect(pressed(stackButton())).toBe(true);
    expect(localStorage.getItem(PREF_NW_VIEW_KEY)).toBe('"line"');
  });

  /**
   * The imposition is an overlay and not a change, so lifting it gives the reader back
   * what they had chosen, one category and every category alike, since neither is a
   * request to see anything apart.
   */
  it('gives the chosen view back as soon as the selection falls to one category', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    const { unmount } = render(card(THREE, ['courant', 'livret']));
    expect(pressed(stackButton())).toBe(true);
    unmount();

    render(card(THREE, ['livret']));
    expect(pressed(lineButton())).toBe(true);
    expect(screen.queryByText('Immobilier', { ignore: '.sr-only *' })).toBeNull();
  });

  it('gives it back as well when the reader goes back to every category', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    render(card(THREE, null));

    expect(pressed(lineButton())).toBe(true);
  });

  /**
   * The hand wins. The control is drawn while the imposition holds precisely so that it
   * can be answered, and a reader who says "no, the total's curve" about a selection is
   * not asked again on their next keystroke on that same selection.
   */
  it("lets the reader's own gesture win for as long as the selection lasts", () => {
    const { unmount } = render(card(THREE, ['courant', 'livret']));
    fireEvent.click(lineButton());
    expect(pressed(lineButton())).toBe(true);
    expect(screen.queryByText('Immobilier', { ignore: '.sr-only *' })).toBeNull();
    unmount();

    // Same selection, drawn again: the answer holds rather than being re-imposed.
    render(card(THREE, ['courant', 'livret']));
    expect(pressed(lineButton())).toBe(true);
  });

  /**
   * And that answer is about the selection, not about the reader: it stays out of the
   * standing choice, which is handed back untouched the moment the selection lets go.
   */
  it('keeps that gesture out of the persisted choice', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"');
    const { unmount } = render(card(THREE, ['courant', 'livret']));
    fireEvent.click(lineButton());
    expect(pressed(lineButton())).toBe(true);
    expect(localStorage.getItem(PREF_NW_VIEW_KEY)).toBe('"stack"');
    unmount();

    render(card(THREE, null));
    expect(pressed(stackButton())).toBe(true);
  });

  // The same two boxes in the other order are the same question, and the answer to it
  // holds: the selection is filed sorted, the way the route is asked for it.
  it('recognises the same selection whatever the order of the clicks', () => {
    const { unmount } = render(card(THREE, ['courant', 'livret']));
    fireEvent.click(lineButton());
    unmount();

    render(card(THREE, ['livret', 'courant']));
    expect(pressed(lineButton())).toBe(true);
  });

  /**
   * A different set of boxes is a different question, so the answer to the previous one
   * stops applying instead of following the reader around: they get the composition the
   * new selection asks for, and would have to say so again if they still disagree.
   */
  it('imposes the composition again when the selection changes', () => {
    const { unmount } = render(card(THREE, ['courant', 'livret']));
    fireEvent.click(lineButton());
    unmount();

    render(card(THREE, ['crypto', 'livret']));
    expect(pressed(stackButton())).toBe(true);
  });

  /**
   * Two ticked categories of which only one holds anything decomposes into a single
   * band, and the answer says so by sending fewer than two stack categories. Nothing is
   * imposed there, because there is nothing to impose and no control to answer with.
   */
  it('imposes nothing when the answer carries a single band', () => {
    render(card(['courant'], ['courant', 'livret']));

    expect(toggle()).toBeNull();
    expect(screen.queryByText('Immobilier', { ignore: '.sr-only *' })).toBeNull();
  });

  /**
   * 36px for a thumb, and 28px square for a pointer, which is what the allocation
   * card's view pair is drawn at. Asked for unconditionally, the floor made this the
   * tallest control in a header a mouse reads, so the variant is the assertion: a bare
   * `min-h-9` also contains the string a looser check looks for.
   */
  it('asks the pointer for its 36px, and stays square at 28px without it', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    for (const name of ['Courbe du total', 'Composition par catégorie']) {
      const className = screen.getByRole('button', { name }).className;
      expect(className).toContain('pointer-coarse:min-h-9');
      expect(className).toContain('pointer-coarse:min-w-9');
      expect(className).not.toMatch(/(?<![\w:-])min-[hw]-11/);
      expect(className).toContain('p-1.5');
    }
  });
});

/**
 * Pressing a band in the legend draws that band alone.
 *
 * The bands themselves are recharts' business and jsdom gives the drawing no width, so
 * what is asserted here is everything the card writes in HTML around it: which rows are
 * pressed, what the sentence under them says, and, the one that matters most, that a row
 * whose band is off the drawing still prints its amount. That row is the only tooltip
 * a thumb has, and a filter that took the figures away with the band would cost the phone
 * the whole reading.
 */
describe('NetWorthChartCard: filtering the stack from its legend', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"'));
  afterEach(() => {
    cleanup();
    localStorage.removeItem(PREF_NW_VIEW_KEY);
    localStorage.removeItem(PREF_NW_VIEW_OVERRIDE_KEY);
  });

  /** A legend row, by the words it starts with. */
  const row = (label: string) =>
    screen.getAllByRole('button').find((b) => b.textContent?.startsWith(label))!;
  const isPressed = (label: string) => row(label).getAttribute('aria-pressed') === 'true';
  const showAll = () => screen.queryByRole('button', { name: 'Tout afficher' });

  it('shows the whole stack, and nothing pressed, until the reader presses a band', () => {
    render(card(THREE));

    expect(isPressed('Immobilier')).toBe(false);
    expect(isPressed('Comptes courants')).toBe(false);
    expect(showAll()).toBeNull();
  });

  it('keeps one band when it is pressed, and takes a second on a second press', () => {
    render(card(THREE));

    fireEvent.click(row('Immobilier'));
    expect(isPressed('Immobilier')).toBe(true);
    expect(isPressed('Comptes courants')).toBe(false);
    expect(screen.getByText(/1 bande affichée sur 3/, { ignore: '.sr-only *' })).toBeTruthy();

    // "Livrets et/ou Crypto": more than one at a time is the point of the gesture.
    fireEvent.click(row('Comptes courants'));
    expect(isPressed('Immobilier')).toBe(true);
    expect(isPressed('Comptes courants')).toBe(true);
    expect(screen.getByText(/2 bandes affichées sur 3/, { ignore: '.sr-only *' })).toBeTruthy();
  });

  // The legend is the phone's tooltip before it is a filter, and it stays one.
  it('goes on printing the amount and the share of a band it has taken off the drawing', () => {
    render(card(THREE));
    fireEvent.click(row('Comptes courants'));

    expect(row('Immobilier').textContent).toMatch(/285\s000\s€/);
    expect(row('Immobilier').textContent).toContain('81,6\u202f%');
  });

  /**
   * The choice this screen makes about the figures, which is the half of the gesture that
   * can be read wrong. Framing on the chosen bands is the only framing that answers the
   * request, since a net worth of 218 670 over two bands worth 2 500 draws them as a flat
   * rule at the foot of the plot. So the total's curve leaves the drawing while the filter
   * holds, its legend entry with it, and the sentence says where that figure still is.
   */
  it('frames on the chosen bands, and says where the total went', () => {
    render(card(THREE));
    const named = () =>
      screen.getAllByRole('listitem').find((li) => li.textContent?.startsWith('Patrimoine net'));
    expect(named()).toBeTruthy();

    fireEvent.click(row('Comptes courants'));
    expect(
      screen.getByText(/le montant en haut reste le total/, { ignore: '.sr-only *' }),
    ).toBeTruthy();
    expect(named()).toBeUndefined();

    // And the amount itself never moved: it is the card's own headline, above the chart.
    // Twice on screen, the second copy being the invisible one that holds the cell's width.
    expect(screen.getAllByText(/218\s669,67\s€/, { ignore: '.sr-only *' }).length).toBeGreaterThan(
      0,
    );
  });

  // The line comes back with the bands, so the legend never names a stroke nobody draws.
  it('puts the total back on the drawing when the filter is lifted', () => {
    render(card(THREE));
    fireEvent.click(row('Comptes courants'));
    fireEvent.click(showAll()!);

    const total = screen
      .getAllByRole('listitem')
      .find((li) => li.textContent?.startsWith('Patrimoine net'));
    expect(total!.textContent).toMatch(/218\s670\s€/);
  });

  // Two ways back, and neither of them is a guess: the button, and the last press undone.
  it('gives every band back from the button', () => {
    render(card(THREE));
    fireEvent.click(row('Immobilier'));
    fireEvent.click(row('Comptes courants'));

    fireEvent.click(showAll()!);
    expect(isPressed('Immobilier')).toBe(false);
    expect(isPressed('Comptes courants')).toBe(false);
    expect(showAll()).toBeNull();
  });

  it('gives them back as well when the last chosen band is pressed again', () => {
    render(card(THREE));
    fireEvent.click(row('Immobilier'));
    fireEvent.click(row('Immobilier'));

    expect(isPressed('Immobilier')).toBe(false);
    expect(showAll()).toBeNull();
  });

  // A row a thumb has to hit, so it asks the pointer for its 36px and never a width.
  it('asks the pointer for the 36px floor on the rows it made pressable', () => {
    render(card(THREE));

    const className = row('Immobilier').className;
    expect(className).toContain('pointer-coarse:min-h-9');
    expect(className).not.toMatch(/(?<![\w:-])min-h-9/);
  });
});

/**
 * Pointing at a row of the legend.
 *
 * The row was already lighting its band on the drawing and doing nothing to itself, so
 * the one part of the card that did not show the highlight was the part that caused it.
 * It now lights and steps back exactly as the allocation ring's legend does, right beside
 * it on the same page, which is the whole of the request: the same gesture answered the
 * same way on two cards a reader reads at once.
 *
 * Decoration still, and only that: no figure appears and none goes away, so a thumb with
 * no hover and a reader on the keyboard lose nothing. Every amount a bubble could have
 * shown here is already printed on the very row the pointer is resting on, and for the
 * only date that needs no choosing, the latest.
 */
describe('NetWorthChartCard: the stack legend under the pointer', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"'));
  afterEach(() => {
    cleanup();
    localStorage.removeItem(PREF_NW_VIEW_KEY);
    localStorage.removeItem(PREF_NW_VIEW_OVERRIDE_KEY);
  });

  /** A legend row, by the words it starts with. */
  const row = (label: string) =>
    screen.getAllByRole('button').find((b) => b.textContent?.startsWith(label))!;
  /** The total's entry, which is a line of the legend and not one of the bands. */
  const total = () =>
    screen.getAllByRole('listitem').find((li) => li.textContent?.startsWith('Patrimoine net'))!;

  it('dims nothing while nobody is pointing at the legend', () => {
    render(card(THREE));

    for (const label of ['Immobilier', 'Comptes courants']) {
      expect(row(label).style.opacity).toBe('1');
      expect(row(label).className).not.toContain('bg-surface-2');
    }
  });

  it('lights the hovered row and steps the others back', () => {
    render(card(THREE));

    fireEvent.mouseEnter(row('Immobilier'));

    expect(row('Immobilier').style.opacity).toBe('1');
    expect(row('Immobilier').className).toContain('bg-surface-2');
    // The same 0,3 the allocation ring steps its own rows back by, and that is the point:
    // one rule rather than two that look alike until one of them is tuned.
    expect(row('Comptes courants').style.opacity).toBe('0.3');
  });

  // The curve drawn over the bands is not one of them, so it is not a thing the pointer
  // is choosing between. It keeps its full strength on the drawing; it keeps it here.
  it('leaves the total standing while a band is pointed at', () => {
    render(card(THREE));

    fireEvent.mouseEnter(row('Immobilier'));

    expect(total().style.opacity).toBe('');
    expect(total().textContent).toMatch(/218\s670\s€/);
  });

  it('returns the legend to its resting state as soon as the pointer leaves', () => {
    render(card(THREE));

    fireEvent.mouseEnter(row('Immobilier'));
    fireEvent.mouseLeave(row('Immobilier'));

    expect(row('Comptes courants').style.opacity).toBe('1');
    expect(row('Immobilier').className).not.toContain('bg-surface-2');
  });

  // The highlight is a hover and the press is a filter: pointing at a row must not take
  // five bands off the drawing, and a row pressed must go on showing it was pressed.
  it('takes nothing off the drawing, and says nothing was pressed', () => {
    render(card(THREE));

    fireEvent.mouseEnter(row('Immobilier'));

    expect(row('Immobilier').getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Tout afficher' })).toBeNull();
  });
});
