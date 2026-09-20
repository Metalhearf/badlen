import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DashboardData } from '../components/NetWorthOverviewCard';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { categoryParam, PREF_DASHBOARD_CATEGORIES_KEY } = await import('./Dashboard');
const { MultiSelect } = await import('../components/ui');
const { categoryOptions } = await import('../components/accounts/categories');
const { ACCOUNT_CATEGORIES } = await import('@badlen/shared');
const { NetWorthOverviewCard } = await import('../components/NetWorthOverviewCard');
const { PREF_NW_VIEW_KEY, PREF_NW_VIEW_OVERRIDE_KEY } =
  await import('../components/NetWorthChartCard');
const { PREF_LANG_KEY } = await import('../lib/prefs');
const { usePersistentState } = await import('../lib/usePersistentState');
const i18n = (await import('../i18n')).default;

/** recharts measures its box on mount; jsdom lays nothing out and has no observer. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;

/**
 * The wealth filter, now that it takes more than one answer.
 *
 * Three cases have to be right and the third is the one that was never there: nothing
 * ticked, one box, several. What is asserted is the behaviour and not the drawing --
 * what the screen asks the route for, what it keeps across a reload, and what the card
 * says of a figure it cannot fully account for -- because the bands themselves are
 * drawn by recharts into a box jsdom gives no width.
 */
describe('le filtre de categories: ce qui est demande a la route', () => {
  // Nothing ticked is every category, and it is a decision rather than a fallback: the
  // alternative is a reader who unticks their last box and loses the page.
  it('demande tout quand rien n est coche', () => {
    expect(categoryParam([])).toBe('all');
  });

  it('demande une seule categorie exactement comme le filtre a choix unique le faisait', () => {
    expect(categoryParam(['livret'])).toBe('livret');
  });

  // One set, one request: two readers who ticked the same two boxes in a different
  // order share a cache entry instead of asking the same question twice.
  it('demande un lot trie, quel que soit l ordre des clics', () => {
    expect(categoryParam(['livret', 'crypto'])).toBe('crypto,livret');
    expect(categoryParam(['crypto', 'livret'])).toBe('crypto,livret');
  });
});

/**
 * Ce que le filtre propose, et dans quel ordre.
 *
 * Il portait six categories sur dix, ecrites a la main dans la page: un lecteur qui tient
 * un bien, une SCPI, un objet ou un pret n avait pas de case pour lui, et donc aucun moyen
 * de lire sa courbe sur cette categorie-la. La liste est derivee maintenant, et son ordre
 * est l ordre partage -- le meme que la barre laterale et que les cartes du patrimoine.
 */
describe('le filtre de categories: ce qu il propose', () => {
  it('offre toutes les categories, du plus courant au plus rare', async () => {
    await i18n.changeLanguage('fr');
    expect(categoryOptions().map((o) => o.label)).toEqual([
      'Comptes courants',
      'Livrets',
      'Actions & Fonds',
      'Immobilier',
      'Crypto',
      'Pierre-papier',
      'Crowdlending',
      'Objets & collections',
      'Prêts / passifs',
      'Autre',
    ]);
  });

  /* Les valeurs sont les mots que la route attend, et non les mots que le lecteur lit. */
  it('nomme chaque case par la categorie que la route connait', () => {
    expect(categoryOptions().map((o) => o.value)).toEqual([...ACCOUNT_CATEGORIES]);
  });
});

describe('le filtre de categories: le selecteur a cases', () => {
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
        summarize={(p) =>
          p.length <= 2 ? p.map((o) => o.label).join(', ') : `${p.length} catégories`
        }
      />
    );
  }

  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Catégories affichées' }));
  const tick = (label: string) =>
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: label }));

  afterEach(() => {
    cleanup();
    localStorage.removeItem(PREF_DASHBOARD_CATEGORIES_KEY);
  });

  it('accumule les cases plutot que de remplacer le choix precedent', () => {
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

  it('rend le choix au rechargement, sans le redemander', () => {
    localStorage.setItem(PREF_DASHBOARD_CATEGORIES_KEY, JSON.stringify(['livret', 'crypto']));
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Catégories affichées' }).textContent).toContain(
      'Livrets, Crypto',
    );
  });

  it('ramene a toutes les categories quand la derniere case est decochee', () => {
    localStorage.setItem(PREF_DASHBOARD_CATEGORIES_KEY, JSON.stringify(['livret']));
    render(<Harness />);
    open();
    tick('Livrets');
    expect(JSON.parse(localStorage.getItem(PREF_DASHBOARD_CATEGORIES_KEY)!)).toEqual([]);
    expect(screen.getByRole('button', { name: 'Catégories affichées' }).textContent).toContain(
      'Toutes les catégories',
    );
  });

  // The first entry is one of the answers and not a "clear" link: ticking nothing and
  // pressing it are the same request, which is why it carries the empty state.
  it('offre le retour a toutes les categories en tete de liste', () => {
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
    changeGross: null,
    flowsKnown: false,
    ...overrides,
  };
}

describe('la carte sous un filtre: ce qu elle affiche et ce qu elle retient', () => {
  beforeAll(async () => {
    localStorage.setItem(PREF_LANG_KEY, 'fr');
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  const card = (data: DashboardData) =>
    render(
      <NetWorthOverviewCard
        data={data}
        window="1y"
        onWindowChange={() => {}}
        chartHeightClass="h-72"
      />,
    );

  it('affiche la valeur du sous-ensemble, qui est la somme de ses categories', () => {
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

  it('offre la decomposition du sous-ensemble, en ses categories a lui', () => {
    card(subset());
    expect(screen.getByRole('group', { name: 'Lecture du graphique' })).toBeTruthy();
  });

  // What the product cannot say of a pot mixing dated flows with typed balances. The
  // figures stay -- the value really did move by that much -- but the card says what
  // they are, rather than letting the pill be read as a return.
  it('dit que les versements sont dedans quand le lot ne les date pas', () => {
    card(subset());
    expect(screen.getByText(/mouvement de la valeur/)).toBeTruthy();
  });

  it('ne dit rien de tel du patrimoine entier, ou les virements sont internes', () => {
    card(subset({ categories: null, category: 'all' }));
    expect(screen.queryByText(/mouvement de la valeur/)).toBeNull();
  });

  it('ne dit rien de tel d un lot dont chaque categorie date ses mouvements', () => {
    card(subset({ categories: ['crypto', 'investissement'], flowsKnown: true }));
    expect(screen.queryByText(/mouvement de la valeur/)).toBeNull();
  });

  // The chip above says a year; the answer says it measured from 17 August. Which of
  // the two the label names is the whole of what the reader has to go on.
  it('names the day the answer measures from, rather than the chip it cannot fill', () => {
    const data = subset();
    card({ ...data, change: { ...data.change!, from: '2026-08-17' } });
    expect(screen.getByText(/^Variation depuis le /).textContent).toMatch(/17.*2026/);
    expect(screen.queryByText('Variation sur la période')).toBeNull();
  });

  it('names no day when the answer covers the chip', () => {
    card(subset());
    expect(screen.getByText('Variation sur la période')).toBeTruthy();
  });
});

/**
 * The wiring, which is what makes the two pages drawing this block behave identically:
 * the imposition is read off the answer (`categories` and `category`), so neither page
 * says anything about it and a page with no filter cannot get it wrong. The rule itself
 * -- what it must not overwrite, and what a hand does to it -- is proved one level down
 * in `NetWorthChartCard.stack.test.tsx`; asserted here is only that the block hands the
 * selection over, and hands nothing over when there is no selection.
 */
describe('la carte sous un filtre: ce que la selection decide du dessin', () => {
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
        window="1y"
        onWindowChange={() => {}}
        chartHeightClass="h-72"
      />,
    );
  const stackPressed = () =>
    screen
      .getByRole('button', { name: 'Composition par catégorie' })
      .getAttribute('aria-pressed') === 'true';

  it('ouvre sur la composition quand deux categories sont cochees', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    card(subset());
    expect(stackPressed()).toBe(true);
  });

  // The whole wealth is not a request to see anything apart, and neither is one
  // category: both hand the reader back their own reading. This is also the wealth
  // screen's case exactly, which draws the same block and passes no filter at all.
  it('rend la vue choisie pour le patrimoine entier', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    card(subset({ categories: null, category: 'all' }));
    expect(stackPressed()).toBe(false);
  });

  it('rend la vue choisie pour une categorie unique', () => {
    localStorage.setItem(PREF_NW_VIEW_KEY, '"line"');
    card(subset({ categories: ['livret'], category: 'livret' }));
    expect(stackPressed()).toBe(false);
  });
});
