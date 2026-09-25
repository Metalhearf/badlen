import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { NetWorthChartCard, PREF_NW_VIEW_KEY, PREF_NW_VIEW_OVERRIDE_KEY } =
  await import('./NetWorthChartCard');
const { PREF_LANG_KEY } = await import('../lib/prefs');
const i18n = (await import('../i18n')).default;

/** recharts measures its box on mount; jsdom lays nothing out and has no observer. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;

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
      changeAbs={13069.43}
      changePct={14.8368}
      window="1y"
      chartData={POINTS}
      stackCategories={stackCategories}
      selectedCategories={selectedCategories}
      gradientId="t"
      chartHeightClass="h-72"
    />
  );
}

const toggle = () => screen.queryByRole('group', { name: 'Lecture du graphique' });
const stackButton = () => screen.getByRole('button', { name: 'Composition par catégorie' });
const lineButton = () => screen.getByRole('button', { name: 'Courbe du total' });
const pressed = (button: HTMLElement) => button.getAttribute('aria-pressed') === 'true';
/** The three categories of `POINTS`, as the dashboard filter would ask for them. */
const THREE = ['courant', 'investissement', 'immobilier'];

describe('NetWorthChartCard: la bascule courbe / composition', () => {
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
  it('ne propose rien a decomposer quand la courbe est deja une seule categorie', () => {
    render(card(null));
    expect(toggle()).toBeNull();
  });

  it('ne propose rien non plus pour un patrimoine d une seule categorie', () => {
    render(card(['courant']));
    expect(toggle()).toBeNull();
  });

  // The maintainer's call of 2026-09-24: the wealth opens taken apart, and the reading it
  // opens on is the first button of the pair.
  it('ouvre sur la composition, et le dit dans l etat du bouton', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    expect(pressed(stackButton())).toBe(true);
    expect(pressed(lineButton())).toBe(false);
    expect(screen.getByText('Immobilier')).toBeTruthy();
  });

  it('met la composition en premier bouton', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    const buttons = within(toggle()!).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Composition par catégorie',
      'Courbe du total',
    ]);
  });

  it('garde la courbe au lecteur qui l avait deja choisie', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    render(card(['courant', 'investissement', 'immobilier']));
    expect(pressed(lineButton())).toBe(true);
  });

  /**
   * The legend is the phone's tooltip: a thumb has no hover, so what the pointer
   * would reveal at any date is printed for the latest one. Every band is named, with
   * its amount and its share of the gross wealth the bands add up to (349 069,33).
   */
  it('nomme chaque bande, son montant et sa part, sous le dessin', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    fireEvent.click(stackButton());

    expect(screen.getByText('Immobilier')).toBeTruthy();
    expect(screen.getByText(/285\s000\s€/)).toBeTruthy();
    expect(screen.getByText('81,6 %')).toBeTruthy();
    expect(screen.getByText('Comptes courants')).toBeTruthy();
    expect(screen.getByText('0,7 %')).toBeTruthy();
  });

  /**
   * The curve drawn over the bands is the one the header is set to. On the gross side it
   * rides the top of the stack; on the net side it runs below it by the debts, and the
   * maintainer saw it there as a line the legend never mentioned. So it is named, in both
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
  it('garde son etat au dela du montage', () => {
    const { unmount } = render(card(['courant', 'investissement', 'immobilier']));
    fireEvent.click(stackButton());
    expect(localStorage.getItem(PREF_NW_VIEW_KEY)).toBe('"stack"');
    unmount();

    render(card(['courant', 'investissement', 'immobilier']));
    expect(stackButton().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Immobilier')).toBeTruthy();
  });

  /**
   * The wish outlives the answer it was made on. A reader who last asked for the
   * composition and then filters the curve down to one category must get the curve,
   * not an empty stack, and must get the composition back when the filter is lifted.
   */
  it('retombe sur la courbe quand la reponse n a plus rien a decomposer', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"stack"');
    render(card(null));

    expect(toggle()).toBeNull();
    expect(screen.queryByText('Immobilier')).toBeNull();
  });

  /**
   * Ticking a second category is asking to see the two apart, and one added-up curve
   * does not answer that. So the selection brings the composition, whatever reading the
   * reader had stored beside it.
   */
  it('amene la composition des que la selection porte deux categories', () => {
    render(card(THREE, ['courant', 'livret']));

    expect(pressed(stackButton())).toBe(true);
    expect(screen.getByText('Immobilier')).toBeTruthy();
  });

  /**
   * And brings it without taking anything: the reader never asked for the bands, so
   * nothing about the bands may be written down as their preference. This is the whole
   * point of the two keys, and the assertion is the stored value rather than the screen.
   */
  it('ne recrit pas le choix du lecteur en l amenant', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    render(card(THREE, ['courant', 'livret']));

    expect(pressed(stackButton())).toBe(true);
    expect(localStorage.getItem(PREF_NW_VIEW_KEY)).toBe('"line"');
  });

  /**
   * The imposition is an overlay and not a change, so lifting it gives the reader back
   * what they had chosen -- one category and every category alike, since neither is a
   * request to see anything apart.
   */
  it('rend la vue choisie des que la selection retombe a une seule categorie', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    const { unmount } = render(card(THREE, ['courant', 'livret']));
    expect(pressed(stackButton())).toBe(true);
    unmount();

    render(card(THREE, ['livret']));
    expect(pressed(lineButton())).toBe(true);
    expect(screen.queryByText('Immobilier')).toBeNull();
  });

  it('rend la vue choisie aussi bien quand le lecteur revient a toutes les categories', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    render(card(THREE, null));

    expect(pressed(lineButton())).toBe(true);
  });

  /**
   * The hand wins. The control is drawn while the imposition holds precisely so that it
   * can be answered, and a reader who says "no, the total's curve" about a selection is
   * not asked again on their next keystroke on that same selection.
   */
  it('laisse le geste du lecteur gagner pendant que la selection multiple dure', () => {
    const { unmount } = render(card(THREE, ['courant', 'livret']));
    fireEvent.click(lineButton());
    expect(pressed(lineButton())).toBe(true);
    expect(screen.queryByText('Immobilier')).toBeNull();
    unmount();

    // Same selection, drawn again: the answer holds rather than being re-imposed.
    render(card(THREE, ['courant', 'livret']));
    expect(pressed(lineButton())).toBe(true);
  });

  /**
   * And that answer is about the selection, not about the reader: it stays out of the
   * standing choice, which is handed back untouched the moment the selection lets go.
   */
  it('garde ce geste hors du choix persistant', () => {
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
  it('reconnait la meme selection quel que soit l ordre des clics', () => {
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
  it('reimpose la composition quand la selection change', () => {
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
  it('n impose rien quand la reponse ne porte qu une seule bande', () => {
    render(card(['courant'], ['courant', 'livret']));

    expect(toggle()).toBeNull();
    expect(screen.queryByText('Immobilier')).toBeNull();
  });

  /**
   * 44px for a thumb, and 28px square for a pointer, which is what the allocation
   * card's view pair is drawn at. Asked for unconditionally, the floor made this the
   * tallest control in a header a mouse reads, so the variant is the assertion: a bare
   * `min-h-11` also contains the string a looser check looks for.
   */
  it('demande ses 44 px au pointeur, et reste carre a 28 px sans lui', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    for (const name of ['Courbe du total', 'Composition par catégorie']) {
      const className = screen.getByRole('button', { name }).className;
      expect(className).toContain('pointer-coarse:min-h-11');
      expect(className).toContain('pointer-coarse:min-w-11');
      expect(className).not.toMatch(/(?<![\w:-])min-[hw]-11/);
      expect(className).toContain('p-1.5');
    }
  });
});
