import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../test/localStorage';
import type { AssetRow } from './accounts/assets';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

vi.mock('../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: FakeApiError,
}));

const { AssetsTable } = await import('./accounts/AssetsTable');
const { LISTS_ACCOUNTS } = await import('./accounts/categories');
const { HeldLinesOverview } = await import('./accounts/HeldLinesOverview');
const { OperationsOverview } = await import('./accounts/OperationsOverview');
const { Performance } = await import('../pages/Performance');
const { Projections } = await import('../pages/Projections');
const { MonteCarlo } = await import('./tools/MonteCarlo');
const i18n = (await import('../i18n')).default;

/**
 * The money grids, at a width that cannot hold them.
 *
 * The defect these guard is one a screenshot shows and no test can: a table served at
 * its desktop width inside a card that scrolls sideways puts the amount column past the
 * right edge, so the demonstration account reads "285 0" and nothing says a swipe is
 * needed. Measured across the positions and operations tables and the table of a
 * category's accounts, 135 amounts were drawn outside the window at 390px and 768px.
 * `AssetsTable`, which lists a category's accounts and an account's lines, answers for
 * that last one here.
 *
 * The analysis pages carry the same defect, and a sweep only finds it there when it
 * looks inside a scrolling card. At 390px the monthly calendar of /performance hides
 * 638px of itself and severs thirteen figures mid-character; the annual summary, the
 * Monte-Carlo calibration table and the milestone strip of /projections each hide their
 * own. They take the same shape here, and the four describes below check the same two
 * things the first three do.
 *
 * What is checked here is what a browser cannot be asked in jsdom — there is no layout,
 * so there is no width and no truncation to observe. What jsdom *can* answer is which of
 * the two shapes was chosen and whether the shape kept everything the table offered: the
 * whole amount as one string, the sort, the fold, and the actions. The pixels themselves
 * are measured against a running instance, by a Range over every euro amount on the page.
 */

/** jsdom lays nothing out, so every box measures zero. This is the layout. */
function layOut(width: number) {
  const original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (): DOMRect {
    return {
      width,
      height: 400,
      top: 0,
      left: 0,
      right: width,
      bottom: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  };
  return () => {
    Element.prototype.getBoundingClientRect = original;
  };
}

/** A phone, and a desktop, in the only terms the hook reads. */
const PHONE = 390 - 32;
const DESKTOP = 1280 - 248 - 48;

function mount(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/**
 * Lets react-query settle. `act` alone never resolves a `useQuery`: the promise needs a
 * macrotask, and the queries on these pages chain (a page waits on its accounts, then on
 * its categories), so one is not enough for all three.
 */
async function settle() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/**
 * fr-FR separates its thousands with U+202F and its euro sign with U+00A0, which is the
 * whole reason an amount is one unbreakable word. Neither is a character to type into an
 * assertion, so both come back to an ordinary space before comparing.
 */
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u202f\u00a0]/g, ' ');

/** Every string the page hands to the reader, one text node at a time. */
function textNodes(root: Node = document.body): string[] {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(plain(n.textContent).trim());
  return out;
}

let restore = () => {};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  restore();
  restore = () => {};
  cleanup();
  vi.clearAllMocks();
  // The grouped view remembers which categories are folded, and it remembers it in
  // localStorage: a test that folds one leaves the next one looking at a category with
  // no list under it.
  localStorage.clear();
});

/** One row of the assets table, in the only terms the table reads. */
function asset(over: Partial<AssetRow> = {}): AssetRow {
  return {
    id: 'acc-1',
    name: 'Résidence principale',
    subtitle: 'BoursoBank',
    typeKey: 'immobilier',
    typeLabel: 'Immobilier',
    color: '#888888',
    institution: 'BoursoBank',
    value: '285000',
    gainAbs: null,
    gainPct: null,
    gainBase: null,
    ytdAbs: null,
    ytdPct: null,
    ytdBase: null,
    spark: null,
    to: '/patrimoine/immobilier/compte/acc-1',
    toLabel: null,
    archived: false,
    ...over,
  };
}

describe('Les comptes sur un ecran trop etroit pour le tableau', () => {
  const table = () => (
    <AssetsTable
      rows={[asset(), asset({ id: 'acc-2', name: 'Studio locatif', value: '120000' })]}
      label="Vos comptes"
      holds={LISTS_ACCOUNTS}
      storageKey="badlen:test:assets"
      emptyLabel="Aucun compte"
    />
  );

  it('donne une liste d enregistrements, et non le tableau', async () => {
    restore = layOut(PHONE);
    mount(table());
    await settle();

    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('list', { name: 'Vos comptes' })).toBeTruthy();
  });

  it('garde le tableau des qu il tient', async () => {
    restore = layOut(DESKTOP);
    mount(table());
    await settle();

    expect(document.querySelector('table')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Vos comptes' })).toBeNull();
  });

  /**
   * The repair itself. The amount has to reach the reader as one whole text node, so the
   * assertion is on a node equal to it and not on a page that merely contains it: "285 0"
   * is a substring of "285 000,00 €", and a substring is exactly what the defect draws.
   */
  it('ecrit le solde en entier, dans un seul noeud', async () => {
    restore = layOut(PHONE);
    mount(table());
    await settle();

    // The account's own value, and the total of the two rows: both whole, both once.
    expect(textNodes().filter((s) => s === '285 000,00 €')).toHaveLength(1);
    expect(textNodes().filter((s) => s === '405 000,00 €')).toHaveLength(1);
  });

  /** The value carries the name of the column it left behind, for a reader who hears it. */
  it('nomme le montant pour un lecteur d ecran', async () => {
    restore = layOut(PHONE);
    mount(table());
    await settle();

    const record = screen.getByRole('list', { name: 'Vos comptes' }).querySelector('li')!;
    expect(plain(record.textContent)).toContain('Valeur 285 000,00 €');
  });

  /** The order of the table, kept: sorting is the same state the headers drive. */
  it('garde le tri quand la table devient une liste', async () => {
    restore = layOut(PHONE);
    mount(table());
    await settle();

    expect(screen.getByRole('button', { name: 'Trier par' })).toBeTruthy();
    const names = () =>
      [...screen.getByRole('list', { name: 'Vos comptes' }).querySelectorAll('li')].map(
        (li) => li.textContent?.match(/Résidence principale|Studio locatif/)?.[0],
      );
    // Value descending is where the table starts, so the biggest comes first.
    expect(names()).toEqual(['Résidence principale', 'Studio locatif']);
  });
});

describe('Les lignes detenues sur un ecran trop etroit pour le tableau', () => {
  const POSITION = {
    id: 'p1',
    name: 'iShares Core MSCI World',
    ticker: 'IWDA.AS',
    isin: null,
    kind: 'etf',
    accountId: 'a1',
    accountName: 'PEA',
    accountType: 'pea',
    accountOpenedAt: null,
    quantity: 494,
    quantityFromLots: false,
    costBasis: 35000,
    costBasisUnit: 70.84,
    price: 95,
    value: 46936.13,
    priceDate: null,
    worthlessAt: null,
    quoteCurrency: null,
    weight: 75,
    gainAbs: 11936.13,
    gainPct: 0.341,
    feesTotal: null,
    spark: [1, 2, 3],
    editable: { quantity: '494', costBasis: '35000', feesTotal: null, ter: null },
  };

  const answer = {
    summary: { unrealized: 15069.97, realized: null, total: null },
    positions: [POSITION],
    movements: [],
    pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: null },
  };

  /** The two routes the overview reads: its lines, and which accounts are closed. */
  const served = () =>
    get.mockImplementation((path: string) => Promise.resolve(path === '/positions' ? answer : []));

  it('donne des enregistrements pour les lignes', async () => {
    served();
    restore = layOut(PHONE);
    mount(<HeldLinesOverview />);
    await settle();

    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('list', { name: 'Vos lignes' })).toBeTruthy();
  });

  it('ecrit la valeur de la ligne en entier et la nomme', async () => {
    served();
    restore = layOut(PHONE);
    mount(<HeldLinesOverview />);
    await settle();

    const record = screen.getByRole('list', { name: 'Vos lignes' }).querySelector('li')!;
    expect(plain(record.textContent)).toContain('Valeur 46 936,13 €');
    // And everything the other columns said, still there under it: the kind, the share of
    // the book, the gain, and -- under the name -- the account and the quantity held.
    expect(plain(record.textContent)).toContain('ETF');
    expect(plain(record.textContent)).toContain('PEA');
    expect(plain(record.textContent)).toContain('494 détenus');
    expect(plain(record.textContent)).toContain('Plus-value');
    expect(plain(record.textContent)).toContain('+11 936,13 €');
  });

  /** The name of the row is the button that opens the line's sheet, at either width. */
  it('ouvre la fiche depuis un bouton portant le nom de la ligne', async () => {
    served();
    restore = layOut(PHONE);
    mount(<HeldLinesOverview />);
    await settle();

    expect(
      screen.getByRole('button', { name: 'Ouvrir la ligne iShares Core MSCI World' }),
    ).toBeTruthy();
  });

  it('garde le tableau des qu il tient', async () => {
    served();
    restore = layOut(DESKTOP);
    mount(<HeldLinesOverview />);
    await settle();

    expect(document.querySelector('table')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Vos lignes' })).toBeNull();
  });
});

describe('Les operations sur un ecran trop etroit pour le tableau', () => {
  const TX = {
    id: 't1',
    note: null,
    date: '2026-08-26',
    amount: '-28.00',
    currency: 'EUR',
    label: 'Cinéma',
    type: null,
    fee: null,
    tax: null,
    accountId: 'a1',
    accountName: 'Compte courant',
    categoryId: null as string | null,
    categoryName: null as string | null,
  };

  const route = (path: string) => {
    if (path.startsWith('/categories')) {
      return Promise.resolve([{ id: 'c1', name: 'Loisirs', parentId: null }]);
    }
    if (path.startsWith('/accounts')) {
      return Promise.resolve([{ id: 'a1', name: 'Compte courant', archived: false }]);
    }
    return Promise.resolve({ rows: [TX], total: 1 });
  };

  it('donne une liste d enregistrements, et non le tableau', async () => {
    get.mockImplementation(route);
    restore = layOut(PHONE);
    mount(<OperationsOverview />);
    await settle();

    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('list', { name: 'Opérations' })).toBeTruthy();
  });

  /**
   * The worst of the three: this column sat 250px past the right edge of a phone, so a
   * reader scrolling their operations saw what they spent on and never how much.
   */
  it('ecrit le montant en entier et le nomme', async () => {
    get.mockImplementation(route);
    restore = layOut(PHONE);
    mount(<OperationsOverview />);
    await settle();

    const record = screen.getByRole('list', { name: 'Opérations' }).querySelector('li')!;
    expect(plain(record.textContent)).toContain('Montant -28,00 €');
    // Au format du lecteur, comme la meme date dans le tableau que cette carte remplace:
    // ce registre ecrivait de l ISO en dur, et il etait le seul de la section a le faire.
    expect(plain(record.textContent)).toContain('Date 26 août 2026');
    expect(plain(record.textContent)).toContain('Compte Compte courant');
  });

  it('garde la categorisation et les trois gestes de la ligne', async () => {
    get.mockImplementation(route);
    restore = layOut(PHONE);
    mount(<OperationsOverview />);
    await settle();

    expect(screen.getByRole('combobox', { name: 'Catégorie de Cinéma' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ajouter une note à Cinéma' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Modifier Cinéma' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Supprimer Cinéma' })).toBeTruthy();
  });

  it('garde le tableau des qu il tient', async () => {
    get.mockImplementation(route);
    restore = layOut(DESKTOP);
    mount(<OperationsOverview />);
    await settle();

    expect(document.querySelector('table')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Opérations' })).toBeNull();
  });
});

/* ------------------------------------------------- the analysis pages -- */

const PERFORMANCE = {
  summary: {
    totalValue: 47000,
    investedValue: 47000,
    contributionsNet: 40000,
    contributionsSource: 'lots' as const,
    unrealizedGain: 7000,
    unrealizedGainPct: 17.5,
    tri: 8.1,
    ttwr: 7.4,
    volatility: 12.2,
    sharpe: 0.5,
    riskFreePct: 2,
    feesTotal: 120,
  },
  lotCoverage: { investedLines: 2, linesWithLots: 2, linesWithoutLots: 0 },
  monthly: [{ year: 2019, values: Array<number | null>(12).fill(1.5), annual: 18 }],
  // Euros, which is the mode the calendar opens on and the one whose figures were cut.
  monthlyNet: [
    { year: 2019, values: [...Array<number | null>(11).fill(1234.5), null], annual: 13579.5 },
  ],
  annual: [{ year: 2019, start: 40000, end: 47000, perfPct: 17.5, gainEur: 7000, apports: 0 }],
  drawdownPerf: { current: 0, max: -5, series: [] },
  benchmark: null,
  note: 'Estimation simplifiée.',
  seriesGap: null,
  seriesAssumption: null,
};

/**
 * The monthly calendar is the worst of the four: twelve columns of compact euros ask
 * for 954px, so at 390px it hides 638 of them.
 */
describe('Le calendrier mensuel sur un ecran trop etroit pour la grille', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) =>
      path.startsWith('/analytics/performance')
        ? Promise.resolve(PERFORMANCE)
        : Promise.resolve(null),
    );
  });

  it('donne une liste d annees, et non la grille', async () => {
    restore = layOut(PHONE);
    mount(<Performance />);
    await settle();

    expect(screen.getByRole('list', { name: 'Performances mensuelles' })).toBeTruthy();
  });

  it('garde la grille des qu elle tient', async () => {
    restore = layOut(DESKTOP);
    mount(<Performance />);
    await settle();

    expect(screen.queryByRole('list', { name: 'Performances mensuelles' })).toBeNull();
    expect(document.querySelector('table')).toBeTruthy();
  });

  /**
   * The repair itself. « 1 234,50 € » was drawn as « 1 2 » and the reader was told
   * nothing, so the assertion is on a node equal to the amount and not on a page that
   * merely contains it.
   */
  it('ecrit chaque mois en entier, dans un seul noeud', async () => {
    restore = layOut(PHONE);
    mount(<Performance />);
    await settle();

    // Eleven months of the year carry it; the twelfth has no value and stays empty.
    const year = screen.getByRole('list', { name: 'Performances mensuelles' }).querySelector('li')!;
    expect(textNodes(year).filter((s) => s === '1,2 k €')).toHaveLength(11);
  });

  /** Twelve months, named on screen: a column of figures whose axis is only audible. */
  it('nomme les douze mois et porte le total de l annee', async () => {
    restore = layOut(PHONE);
    mount(<Performance />);
    await settle();

    const year = screen.getByRole('list', { name: 'Performances mensuelles' }).querySelector('li')!;
    const text = plain(year.textContent);
    for (const month of ['JANV', 'FÉVR', 'MARS', 'AVR', 'MAI', 'JUIN', 'DÉC']) {
      expect(text).toContain(month);
    }
    expect(text).toContain("Total de l'année 13,6 k €");
  });

  /** The two chips swap the scope, the unit and the method, and the list obeys them. */
  it('garde le selecteur de perimetre', async () => {
    restore = layOut(PHONE);
    mount(<Performance />);
    await settle();

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Portefeuille investi (%)' }));
    });
    const year = screen.getByRole('list', { name: 'Performances mensuelles' }).querySelector('li')!;
    expect(plain(year.textContent)).toContain('1,5 %');
  });
});

describe('Le bilan annuel sur un ecran trop etroit pour le tableau', () => {
  beforeAll(() => {
    get.mockImplementation((path: string) =>
      path.startsWith('/analytics/performance')
        ? Promise.resolve(PERFORMANCE)
        : Promise.resolve(null),
    );
  });

  it('donne une liste d enregistrements, et nomme ses colonnes a l ecran', async () => {
    restore = layOut(PHONE);
    mount(<Performance />);
    await settle();

    const year = screen.getByRole('list', { name: 'Bilan annuel' }).querySelector('li')!;
    const text = plain(year.textContent);
    // The closing value is the amount of the record, whole and in one node.
    expect(textNodes(year).filter((s) => s === '47 000,00 €')).toHaveLength(1);
    expect(text).toContain('Fin 47 000,00 €');
    // And the three columns that followed it keep their names where an eye can see them:
    // two signed euro amounts under one another say nothing about which is which.
    expect(text).toContain('Début 40 000,00 €');
    expect(text).toContain('Gain marché');
    expect(text).toContain('Épargne / apports');
  });

  it('garde le tableau des qu il tient', async () => {
    restore = layOut(DESKTOP);
    mount(<Performance />);
    await settle();

    expect(screen.queryByRole('list', { name: 'Bilan annuel' })).toBeNull();
  });
});

describe('Le tableau de calibration sur un ecran trop etroit', () => {
  beforeAll(() => {
    get.mockImplementation(() => Promise.resolve({ netWorth: { net: '500000' } }));
  });

  it('donne une liste de taux, et non le tableau', async () => {
    restore = layOut(PHONE);
    mount(<MonteCarlo />);
    await settle();

    expect(document.querySelector('table')).toBeNull();
    const rate = screen
      .getByRole('list', { name: 'Calibrer votre taux de retrait' })
      .querySelector('li')!;
    const text = plain(rate.textContent);
    expect(text).toContain('3,0 %');
    // The success rate was cut at 3px on a phone, so it is checked whole and named.
    expect(text).toContain('Scénarios qui tiennent');
    expect(text).toContain('Capital médian à la fin');
    expect(text).toContain('Retrait annuel');
  });

  it('garde le tableau des qu il tient', async () => {
    restore = layOut(DESKTOP);
    mount(<MonteCarlo />);
    await settle();

    expect(screen.queryByRole('list', { name: 'Calibrer votre taux de retrait' })).toBeNull();
    expect(document.querySelector('table')).toBeTruthy();
  });
});

/**
 * The milestone strip has no table to fall back on and no minimum to read: it is built
 * from fixed widths, so what it needs is arithmetic on how many milestones it holds.
 * Three of them fit a desktop card; eleven fit nothing this app ever draws.
 */
describe('La frise des jalons quand la rangee ne tient pas', () => {
  const milestone = (threshold: number, reached: string | null, projected: string | null) => ({
    threshold,
    reached,
    projected,
    // The ladder's rungs carry what they stand for; these stand in for the deciles.
    share: 50,
    custom: false,
  });
  const answer = (count: number) => ({
    rate: 7,
    milestones: Array.from({ length: count }, (_, i) =>
      i === 0
        ? milestone(1000 * (i + 1), '2019-03', null)
        : milestone(1000 * (i + 1), null, '2027-06'),
    ),
    series: [{ date: '2026-08', total: 200000 }],
  });

  it('dresse la frise quand ses jalons ne tiennent pas dans la carte', async () => {
    get.mockImplementation((path: string) =>
      path.startsWith('/analytics?') ? Promise.resolve(answer(11)) : Promise.resolve(null),
    );
    restore = layOut(PHONE);
    mount(<Projections />);
    await settle();

    const list = screen.getByRole('list', { name: 'Jalons' });
    expect(list.querySelectorAll('li')).toHaveLength(11);
    expect(document.querySelector('.min-w-max')).toBeNull();
  });

  it('laisse la rangee couchee quand elle tient', async () => {
    get.mockImplementation((path: string) =>
      path.startsWith('/analytics?') ? Promise.resolve(answer(3)) : Promise.resolve(null),
    );
    restore = layOut(DESKTOP);
    mount(<Projections />);
    await settle();

    expect(screen.queryByRole('list', { name: 'Jalons' })).toBeNull();
    expect(document.querySelector('.min-w-max')).toBeTruthy();
  });

  /**
   * The rules between the dots share out whatever the card has over the row's floor.
   *
   * Without that the row was laid out at exactly its floor and left flush, so every pixel
   * a wide card offered beyond it piled up past the last milestone: measured on the
   * demonstration account at a 1 600 px window, the card gave its content 1 262 px, the
   * first dot sat 48 px from the inner edge and the last sat 94 px from the other. jsdom
   * has no layout to measure that in, so what is held here is the one property that
   * produces it: the rules grow and the dots do not.
   */
  it('etale les regles dans la place que la carte donne', async () => {
    get.mockImplementation((path: string) =>
      path.startsWith('/analytics?') ? Promise.resolve(answer(3)) : Promise.resolve(null),
    );
    restore = layOut(DESKTOP);
    mount(<Projections />);
    await settle();

    const row = document.querySelector('.min-w-max')!;
    const rules = [...row.children].filter((c) => c.classList.contains('h-0.5'));
    const dots = [...row.children].filter((c) => c.classList.contains('relative'));
    expect(dots).toHaveLength(3);
    expect(rules).toHaveLength(2);
    expect(rules.every((r) => r.classList.contains('grow'))).toBe(true);
    expect(dots.some((d) => d.classList.contains('grow'))).toBe(false);
  });
});

/**
 * Where there is no layout at all, the answer is the table.
 *
 * That is not a detail of the hook, it is what keeps every other test in this app
 * unchanged: jsdom measures every box at zero, and reading zero as "narrower than
 * anything" would quietly put seventy test files in front of a record list.
 */
describe('Quand rien ne mesure rien', () => {
  it('laisse le tableau en place', async () => {
    get.mockImplementation(() => Promise.resolve({ netWorth: { net: '500000' } }));
    mount(<MonteCarlo />);
    await settle();

    expect(document.querySelector('table')).toBeTruthy();
  });
});
