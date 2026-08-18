import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { NetWorthChartCard, PREF_NW_VIEW_KEY } = await import('./NetWorthChartCard');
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

function card(stackCategories: string[] | null) {
  return (
    <NetWorthChartCard
      mode="net"
      onModeChange={() => {}}
      netWorthValue="218669.67"
      changeAbs={13069.43}
      changePct={14.8368}
      window="1y"
      chartData={POINTS}
      stackCategories={stackCategories}
      gradientId="t"
      chartHeightClass="h-72"
    />
  );
}

const toggle = () => screen.queryByRole('group', { name: 'Lecture du graphique' });
const stackButton = () => screen.getByRole('button', { name: 'Composition par catégorie' });

describe('NetWorthChartCard: la bascule courbe / composition', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  afterEach(() => {
    cleanup();
    localStorage.removeItem(PREF_NW_VIEW_KEY);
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

  it('ouvre sur la courbe, et le dit dans l etat du bouton', () => {
    render(card(['courant', 'investissement', 'immobilier']));
    expect(
      screen.getByRole('button', { name: 'Courbe du total' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(stackButton().getAttribute('aria-pressed')).toBe('false');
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
