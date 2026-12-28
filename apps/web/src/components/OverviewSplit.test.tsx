import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { stubElementRect } from '../test/rect';

installLocalStorage();
// jsdom lays nothing out, and the bounds are in pixels of the row: without a width the
// handle would have no travel at all and every case below would read the default.
stubElementRect(1144, 400);

const { OverviewSplit, splitAt, travel, DEFAULT_SPLIT, DEFAULT_WIDE } =
  await import('./OverviewSplit');
const { clearPreferences, getPreferences, setPreference } = await import('../lib/preferences');
const i18n = (await import('../i18n')).default;

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  clearPreferences();
});

const render0 = () =>
  render(<OverviewSplit left={<p>courbe</p>} right={<p>répartition</p>} />).container
    .firstElementChild as HTMLElement;

const handle = () => screen.getByRole('separator');
const now = () => Number(handle().getAttribute('aria-valuenow'));

/** The row a 1440 window gives this screen, which is what the figures below are of. */
const ROW = 1144;

describe('how far the rule may travel', () => {
  it('is what the row has room for, once both panels have their floor', () => {
    // 545 + 8 over 1144 rounds up to 49; 100 - (328 + 8) over 1144 rounds down to 70.
    expect(travel(ROW)).toEqual({ min: 49, max: 70 });
    // A 1280 window: both floors fit, so the default itself moves in to 65 = 100 - 336/984.
    expect(travel(984)).toEqual({ min: 57, max: 65 });
    // 860px holds the curve's floor or the breakdown's, not both: the rule may give the
    // breakdown room and never take more away.
    expect(travel(860)).toEqual({ min: 65, max: DEFAULT_SPLIT });
  });

  it('leaves the handle where it was on a row too narrow for both floors', () => {
    expect(travel(420)).toEqual({ min: DEFAULT_SPLIT, max: DEFAULT_SPLIT });
    // And before anything has been measured, which is the first render.
    expect(travel(0)).toEqual({ min: DEFAULT_SPLIT, max: DEFAULT_SPLIT });
  });
});

describe('where the rule lands under a pointer', () => {
  it('follows it, in percent of the row, read from where the row starts', () => {
    expect(splitAt(572, 0, ROW)).toBe(50);
    expect(splitAt(700, 100, ROW)).toBeCloseTo(52.4, 1);
  });

  // The magnet: 14px of travel either side of the default.
  it('holds at the default within the magnet, and lets go past it', () => {
    const at70 = (DEFAULT_SPLIT / 100) * ROW;
    expect(splitAt(at70 + 13, 0, ROW)).toBe(DEFAULT_SPLIT);
    expect(splitAt(at70 - 13, 0, ROW)).toBe(DEFAULT_SPLIT);
    // 71.3 is past the breakdown's floor, which stops the rule at 70.
    expect(splitAt(at70 + 15, 0, ROW)).toBe(travel(ROW).max);
    expect(splitAt(at70 - 15, 0, ROW)).toBeCloseTo(68.7, 1);
  });

  it('goes no further than the panels stay usable', () => {
    expect(splitAt(-500, 0, ROW)).toBe(travel(ROW).min);
    expect(splitAt(9000, 0, ROW)).toBe(travel(ROW).max);
  });
});

describe('the rule between the two panels', () => {
  /**
   * jsdom lays nothing out, so the height itself is measured in a browser: 468px at
   * both stops and the default, at 1280 and 1440. What is held here is that the row has a height of its own at all: take it
   * away and the row goes back to stretching to its tallest panel, which is the walk
   * this change is about and which no unit test would notice.
   */
  it('carries a height of its own, so neither panel sets the row height', () => {
    installMatchMedia(true);
    expect(render0().className).toContain('lg:min-h-117');
  });

  // The to-do under the allocation is as wide as it only if both rows share the tracks.
  it('draws a lower row on the same two tracks as the cards above it', () => {
    installMatchMedia(true);
    const { container } = render(
      <OverviewSplit
        left={<p>courbe</p>}
        right={<p>répartition</p>}
        lower={
          <>
            <p>dépenses</p>
            <p>à faire</p>
          </>
        }
      />,
    );
    const [top, lower] = [...container.children] as HTMLElement[];
    expect(lower!.style.gridTemplateColumns).toBe(top!.style.gridTemplateColumns);
    expect(lower!.textContent).toBe('dépensesà faire');
    expect(lower!.querySelector('[role="separator"]')).toBeNull();
  });

  it('is not in the document at all where the panels stack', () => {
    installMatchMedia(false);
    const stacked = render0();
    expect(screen.queryByRole('separator')).toBeNull();
    expect(stacked.style.gridTemplateColumns).toBe('');
  });

  /**
   * The ring is drawn by a span and no longer by the handle, so delete that span and the
   * handle keeps its `outline-none` and has no focus indicator at all. Nothing else here
   * would see it.
   */
  it('draws its focus ring on the mark, and nothing on the gutter', () => {
    installMatchMedia(true);
    render0();
    expect(handle().className).toContain('focus-visible:outline-none');
    const painted = [...handle().querySelectorAll('span')];
    expect(
      painted.filter((s) => s.className.includes('group-focus-visible:outline-brand')),
    ).toHaveLength(1);
    // The two card borders, and no third thing standing between the panels.
    expect(painted.filter((s) => s.className.includes('w-px'))).toHaveLength(2);
  });

  /**
   * Pinned as a class because jsdom lays nothing out; the pixels it stands for are
   * `proof/corners-apres.json` (622px of mark on 622px of straight border, 0px adrift).
   */
  it('lights the straight run of the border while held, and never the corners', () => {
    installMatchMedia(true);
    render0();
    const marks = () =>
      [...handle().querySelectorAll('span')].filter((s) => s.className.includes('w-px'));
    expect(marks().every((s) => s.className.includes('h-12'))).toBe(true);

    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(marks().every((s) => s.className.includes('h-[calc(100%-2*var(--radius-card))]'))).toBe(
      true,
    );
    expect(marks().some((s) => s.className.includes('h-full'))).toBe(false);

    fireEvent.keyUp(handle(), { key: 'ArrowLeft' });
    expect(marks().every((s) => s.className.includes('h-12'))).toBe(true);
  });

  it('announces what it splits and where it is', () => {
    installMatchMedia(true);
    render0();
    expect(handle().getAttribute('aria-orientation')).toBe('vertical');
    expect(now()).toBe(DEFAULT_SPLIT);
    expect(handle().getAttribute('aria-valuemin')).toBe('49');
    expect(handle().getAttribute('aria-valuemax')).toBe('70');
    expect(handle().getAttribute('aria-label')).toMatch(/courbe/i);
  });

  it('answers the arrow keys, and stops where the pointer stops', () => {
    installMatchMedia(true);
    render0();
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(now()).toBe(DEFAULT_SPLIT - 1);
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    // The default is also the top of the travel on this row.
    expect(now()).toBe(DEFAULT_SPLIT);

    for (let i = 0; i < 80; i++) fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(now()).toBe(travel(ROW).min);
  });

  // The 1280 window of the dashboard: the allocation's 328px floor, not the 70/30.
  it('opens an unstored split inside the room both panels need, and keeps a stored one clamped', () => {
    installMatchMedia(true);
    Element.prototype.getBoundingClientRect = () =>
      ({
        width: 984,
        height: 400,
        top: 0,
        left: 0,
        right: 984,
        bottom: 400,
        x: 0,
        y: 0,
      }) as DOMRect;
    render0();
    expect(now()).toBe(65);
    cleanup();
    setPreference('overviewSplit', 5000);
    render0();
    expect(now()).toBe(65);
  });

  it('comes back to the default on Home and on a double click', () => {
    installMatchMedia(true);
    render0();
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    fireEvent.keyDown(handle(), { key: 'Home' });
    expect(now()).toBe(DEFAULT_SPLIT);

    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    fireEvent.keyUp(handle(), { key: 'ArrowLeft' });
    fireEvent.doubleClick(handle());
    expect(now()).toBe(DEFAULT_SPLIT);
  });

  /**
   * A preference written on every keystroke of a held arrow is thirty PATCHes a second,
   * which is the same defect a pointer move would cause. The gesture is what is saved,
   * not each step of it.
   */
  it('saves the choice once the gesture ends, and not on every step', () => {
    installMatchMedia(true);
    render0();
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(getPreferences().overviewSplit).toBeUndefined();

    fireEvent.keyUp(handle(), { key: 'ArrowLeft' });
    expect(getPreferences().overviewSplit).toBe(DEFAULT_SPLIT - 2);
  });

  it('opens where the reader left it, and ignores a figure no layout could use', () => {
    installMatchMedia(true);
    setPreference('overviewSplit', 55);
    const kept = render0();
    expect(now()).toBe(55);
    // jsdom 31 writes the zero of a minmax() as 0px; the browser computes the same track.
    expect(kept.style.gridTemplateColumns).toBe('calc(55% - 8px) minmax(0px, 1fr)');

    cleanup();
    setPreference('overviewSplit', 5000);
    render0();
    expect(now()).toBe(travel(ROW).max);
  });
});

describe('the three-card row and its two rules', () => {
  /** A 1920 window with the sidebar open, the row these figures are of. */
  const WIDE_ROW = 1624;
  const atWidth = (width: number) => {
    Element.prototype.getBoundingClientRect = () =>
      ({ width, height: 400, top: 0, left: 0, right: width, bottom: 400, x: 0, y: 0 }) as DOMRect;
  };
  const render3 = () =>
    render(
      <OverviewSplit left={<p>courbe</p>} right={<p>répartition</p>} third={<p>dépenses</p>} />,
    ).container.firstElementChild as HTMLElement;
  const rules = () => screen.getAllByRole('separator');
  const at = (el: HTMLElement) =>
    ['aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map((a) => Number(el.getAttribute(a)));

  /** Measured in a browser: 500px at every combination of the two stops, at 1600 and 1920. */
  it('carries a height of its own, and a rule between each pair of cards', () => {
    installMatchMedia(true);
    atWidth(WIDE_ROW);
    const row = render3();
    expect(row.className).toContain('lg:min-h-125');
    expect(row.style.gridTemplateColumns).toBe('calc(47% - 8px) calc(24% - 16px) minmax(0px, 1fr)');
    expect(rules().map((r) => r.getAttribute('aria-label'))).toEqual([
      'Partage de la rangée entre la courbe et la répartition',
      'Partage de la rangée entre la répartition et les dépenses',
    ]);
    expect(rules().map(at)).toEqual([
      [DEFAULT_WIDE[0], 35, 49],
      [DEFAULT_WIDE[1], 69, 77],
    ]);
  });

  it('stops each rule at the floor of the card between it and the other', () => {
    installMatchMedia(true);
    atWidth(WIDE_ROW);
    render3();
    const [first, second] = rules() as [HTMLElement, HTMLElement];
    for (let i = 0; i < 20; i++) fireEvent.keyDown(second, { key: 'ArrowLeft' });
    expect(at(second)[0]).toBe(69);
    // The allocation is at its floor, so the first rule has nowhere left to go.
    expect(at(first)).toEqual([47, 35, 47]);
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(at(first)[0]).toBe(47);
  });

  it('saves both rules together, apart from the two-card row', () => {
    installMatchMedia(true);
    atWidth(WIDE_ROW);
    render3();
    const second = rules()[1]!;
    fireEvent.keyDown(second, { key: 'ArrowRight' });
    fireEvent.keyUp(second, { key: 'ArrowRight' });
    expect(getPreferences().overviewSplitWide).toEqual([47, 72]);
    expect(getPreferences().overviewSplit).toBeUndefined();
  });

  /**
   * The narrowest row the layout is drawn on. Rounded as one sum, the first rule's
   * bound came out at 48 and the second's minimum at 72 against a maximum of 71, which
   * left the allocation short of its floor.
   */
  it('settles a stored pair no row could hold without shorting the card between', () => {
    installMatchMedia(true);
    atWidth(1304);
    setPreference('overviewSplitWide', [99, 99]);
    render3();
    expect(rules().map(at)).toEqual([
      [44, 43, 44],
      [71, 71, 71],
    ]);
  });
});
