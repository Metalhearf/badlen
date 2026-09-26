import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';

const get = vi.fn();

vi.mock('../../lib/api', () => ({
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
  ({ width: 320, height: 208, top: 0, left: 0, right: 320, bottom: 208, x: 0, y: 0 }) as DOMRect;

const { AccountDistribution, CategoryDistribution } = await import('./DistributionTab');
const { splitAccountsByCategory } = await import('./categories');
const i18n = (await import('../../i18n')).default;

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'PEA Banque du Toucan',
    type: 'pea',
    institution: 'Banque du Toucan',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '8000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    priceAsOf: null,
    balanceAsOf: null,
    unpricedHoldings: 0,
    pricedHoldings: 1,
    ...over,
  };
}

function line(over: Record<string, unknown>) {
  return {
    id: 'pos-1',
    name: 'Mappemonde Actions',
    ticker: 'MAPM.ZZ',
    isin: null,
    kind: 'etf',
    accountId: 'acc-1',
    accountName: 'PEA Banque du Toucan',
    accountType: 'pea',
    accountOpenedAt: null,
    quantity: 42.5,
    quantityFromLots: false,
    costBasis: null,
    costBasisUnit: null,
    price: 188.14,
    value: 6000,
    priceDate: '2026-08-07',
    worthlessAt: null,
    quoteCurrency: null,
    weight: 75,
    gainAbs: null,
    gainPct: null,
    feesTotal: null,
    spark: [],
    editable: {
      quantity: '42.5',
      costBasis: null,
      feesTotal: null,
      ter: null,
      worthlessAt: null,
      entryDate: null,
    },
    ...over,
  };
}

/** The group of one category, built the way the screen itself builds it. */
function groupOf(accounts: ReturnType<typeof account>[], key: string) {
  const split = splitAccountsByCategory(accounts);
  return [...split.assets, ...split.liabilities].find((g) => g.key === key)!;
}

function positions(rows: ReturnType<typeof line>[]) {
  return {
    summary: { unrealized: 0, realized: null, total: null },
    movements: [],
    pricing: { pricedHoldings: rows.length, unpricedHoldings: 0, asOf: null },
    positions: rows,
  };
}

function renderCard(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/**
 * What the card says, with every kind of space flattened to one.
 *
 * The euro amounts carry a narrow no-break space between figure and unit, so a plain
 * `toContain('150 k €')` fails on a card that reads exactly that.
 */
function text(container: HTMLElement) {
  return container.textContent?.replace(/\s+/g, ' ') ?? '';
}

/** The arcs actually drawn, with the two attributes that carry the colour rule. */
function arcs(container: HTMLElement) {
  return [...container.querySelectorAll('.recharts-pie-sector path')].map((p) => ({
    fill: p.getAttribute('fill'),
    opacity: Number(p.getAttribute('fill-opacity')),
  }));
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** Three accounts of one category, largest to smallest once sorted. */
const THREE_ACCOUNTS = [
  account({}),
  account({ id: 'acc-2', name: 'Sérénix AV', type: 'av', valueEur: '2000.00' }),
  account({ id: 'acc-3', name: 'Compte-titres', type: 'cto', valueEur: '10000.00' }),
];

describe('the distribution of a category', () => {
  const THREE = THREE_ACCOUNTS;

  it('gives every account a share, and the total those shares are shares of', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf(THREE, 'investissement')} />,
    );

    expect(arcs(container)).toHaveLength(3);
    // The shares of the total, largest first.
    expect(
      [...container.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ')),
    ).toEqual([
      'Compte-titres50,0 %10 k €',
      'PEA Banque du Toucan40,0 %8 k €',
      'Sérénix AV10,0 %2 k €',
    ]);
    expect(text(container)).toContain('20 k €');
  });

  it("paints the shares in the category's colour, as shades", () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf(THREE, 'investissement')} />,
    );

    // The same hue as the category card and as the dots of the Lignes tab: a purple
    // share beside a green dot would be two colour systems for one account.
    const drawn = arcs(container);
    expect(drawn.map((a) => a.fill)).toEqual([
      'var(--c-equities)',
      'var(--c-equities)',
      'var(--c-equities)',
    ]);
    // And three distinct shades, falling the way the legend is ordered.
    expect(drawn[0]!.opacity).toBe(1);
    expect(drawn[0]!.opacity).toBeGreaterThan(drawn[1]!.opacity);
    expect(drawn[1]!.opacity).toBeGreaterThan(drawn[2]!.opacity);
  });

  /**
   * The full disc is the answer, and not a missing answer.
   *
   * A disc of one slice teaches the count: at a glance the reader sees they have one
   * account open in the category, in the same shape they read everywhere else rather
   * than in a paragraph.
   */
  it('draws the full disc of a single account rather than writing a sentence', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf([account({})], 'investissement')} />,
    );

    const drawn = arcs(container);
    expect(drawn.length).toBe(1);
    expect(drawn[0]!.fill).toBe('var(--c-equities)');
    expect(drawn[0]!.opacity).toBe(1);
    // And the legend says whose the disc is, and that it is the whole of it.
    expect(text(container)).toContain('PEA Banque du Toucan');
    expect(text(container)).toContain('100');
  });

  /**
   * The ring is hidden from assistive technology because the legend already says everything
   * it shows, in words and in figures. recharts puts a `tabindex="0"` on the `<svg>` it
   * draws and another on the group of slices, so the tab stops twice on a picture the screen
   * reader has been told does not exist, announcing nothing at all.
   */
  it('puts no part of a hidden ring in the tab order', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf(THREE, 'investissement')} />,
    );

    const ring = container.querySelector('[aria-hidden="true"]')!;
    const marked = [...ring.querySelectorAll('[tabindex]')];
    // The two recharts lays down itself, at least: the `<svg>` and the group of slices.
    expect(marked.length).toBeGreaterThanOrEqual(2);
    expect(marked.map((el) => el.getAttribute('tabindex'))).toEqual(
      Array(marked.length).fill('-1'),
    );
  });

  it('draws nothing when no account of the category weighs anything', () => {
    const { container } = renderCard(
      <CategoryDistribution
        group={groupOf(
          [account({ valueEur: '0' }), account({ id: 'acc-2', name: 'CTO', valueEur: '0' })],
          'investissement',
        )}
      />,
    );

    expect(text(container)).toContain('Rien à répartir');
    expect(container.querySelector('svg')).toBeNull();
  });

  it('keeps an overdrawn account out of the circle, named and with its real amount', () => {
    const { container } = renderCard(
      <CategoryDistribution
        group={groupOf(
          [
            account({ id: 'c1', name: 'Compte courant', type: 'checking', valueEur: '2000.00' }),
            account({ id: 'c2', name: 'Compte joint', type: 'checking', valueEur: '1000.00' }),
            account({ id: 'c3', name: 'Compte perso', type: 'checking', valueEur: '-500.00' }),
          ],
          'courant',
        )}
      />,
    );

    expect(arcs(container)).toHaveLength(2);
    expect(text(container)).toContain('Hors du camembert');
    expect(text(container)).toContain('Compte perso');
    expect(text(container)).toContain('-500,00 €');
    // No negative share is announced: the debt total is the denominator of both arcs.
    expect(text(container)).not.toContain('-16');
  });
});

describe('the distribution of the liabilities', () => {
  const DEBTS = [
    account({
      id: 'l1',
      name: 'Prêt immobilier',
      type: 'loan',
      assetClass: 'other',
      valueEur: '-120000.00',
    }),
    account({
      id: 'l2',
      name: 'Prêt studio',
      type: 'loan',
      assetClass: 'other',
      valueEur: '-30000.00',
    }),
  ];

  it('measures every debt against what is owed, and says these are not shares of assets', () => {
    const { container } = renderCard(<CategoryDistribution group={groupOf(DEBTS, 'passif')} />);

    expect(arcs(container)).toHaveLength(2);
    expect(
      [...container.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ')),
    ).toEqual(['Prêt immobilier80,0 %120 k €', 'Prêt studio20,0 %30 k €']);
    expect(text(container)).toContain('Une part de camembert ne peut pas être négative');
    expect(text(container)).toContain('150 k €');
  });

  it('borrows the hue the liabilities card already carries', () => {
    const { container } = renderCard(<CategoryDistribution group={groupOf(DEBTS, 'passif')} />);

    expect(arcs(container).map((a) => a.fill)).toEqual([
      'var(--c-liability)',
      'var(--c-liability)',
    ]);
  });
});

describe('the distribution of one account', () => {
  /** The same answer one level down: a single line draws itself too. */
  it('draws the full disc of a single line', async () => {
    get.mockResolvedValue(positions([line({})]));
    const { container } = renderCard(<AccountDistribution account={account({})} />);
    await settle();

    expect(arcs(container)).toHaveLength(1);
    expect(arcs(container)[0]!.opacity).toBe(1);
    expect(text(container)).toContain('Mappemonde Actions');
  });

  it('divides only the lines of that one account', async () => {
    get.mockResolvedValue(
      positions([
        line({}),
        line({ id: 'pos-2', name: 'Air Solide', value: 2000 }),
        // A line of another account, which must weigh in no share here.
        line({ id: 'pos-3', name: 'Bitcoin', accountId: 'acc-9', value: 50000 }),
      ]),
    );
    const { container } = renderCard(<AccountDistribution account={account({})} />);
    await settle();

    expect(arcs(container)).toHaveLength(2);
    expect(text(container)).toContain('Air Solide');
    expect(text(container)).not.toContain('Bitcoin');
    // The asset class of the account, which is the dot of its row one level above.
    expect(arcs(container)[0]!.fill).toBe('var(--c-equities)');
  });

  it('names a line with no price rather than dropping it out of the total', async () => {
    get.mockResolvedValue(
      positions([
        line({}),
        line({ id: 'pos-2', name: 'Air Solide', value: 2000 }),
        line({ id: 'pos-3', name: 'Obligation X', price: null, value: null }),
      ]),
    );
    const { container } = renderCard(<AccountDistribution account={account({})} />);
    await settle();

    expect(arcs(container)).toHaveLength(2);
    expect(text(container)).toContain('Hors du camembert');
    expect(text(container)).toContain('Obligation X');
    expect(text(container)).toContain('Cours indisponible');
  });

  // The cash is a share like any other now that it is inside the ring: the arcs add up
  // to the amount the heading announces.
  it("gives the account's cash its share of the ring, and warns about nothing", async () => {
    get.mockResolvedValue(
      positions([line({}), line({ id: 'pos-2', name: 'Air Solide', value: 2000 })]),
    );
    const { container } = renderCard(
      <AccountDistribution account={account({ balanceAsOf: '2026-07-31', cashEur: '1000.00' })} />,
    );
    await settle();

    expect(arcs(container)).toHaveLength(3);
    const said = text(container);
    expect(said).toContain('Espèces');
    expect(said).not.toContain("qui n'entrent dans aucune");
  });

  // An empty pocket has no share: an arc of zero degrees is one nobody sees and a legend
  // entry nobody can read.
  it('draws no share for an empty pocket', async () => {
    get.mockResolvedValue(
      positions([line({}), line({ id: 'pos-2', name: 'Air Solide', value: 2000 })]),
    );
    const { container } = renderCard(
      <AccountDistribution account={account({ balanceAsOf: '2026-07-31', cashEur: '0.00' })} />,
    );
    await settle();

    expect(arcs(container)).toHaveLength(2);
    expect(text(container)).not.toContain('Espèces');
  });

  // The same sentence on an account with no pocket: the balance of a life-insurance
  // contract is a stated balance and nothing else, and calling it cash would invent one.
  it('speaks of a stated balance where the account carries no cash pocket', async () => {
    get.mockResolvedValue(
      positions([line({}), line({ id: 'pos-2', name: 'Air Solide', value: 2000 })]),
    );
    const { container } = renderCard(
      <AccountDistribution account={account({ type: 'av', balanceAsOf: '2026-07-31' })} />,
    );
    await settle();

    expect(text(container)).toContain('un solde saisi à la main');
  });

  it('folds the tail of the ranking rather than painting twenty shades', async () => {
    get.mockResolvedValue(
      positions(
        Array.from({ length: 12 }, (_, i) =>
          line({ id: `pos-${i}`, name: `Ligne ${i}`, value: 1000 - i * 10 }),
        ),
      ),
    );
    const { container } = renderCard(<AccountDistribution account={account({})} />);
    await settle();

    expect(arcs(container)).toHaveLength(8);
    // Une seule rangee pour la queue, qui dit combien elle replie et nomme lesquelles.
    expect(screen.getByTitle(/^Ligne 7, Ligne 8, Ligne 9, Ligne 10, Ligne 11$/).textContent).toBe(
      '5 autres',
    );
  });
});

/**
 * Le nom d'une part entier, et la bande qui la porte inchangee.
 *
 * Les deux moities d'une meme decision, prise le 2026-09-04 apres mesure au navigateur
 * sur la categorie Immobilier du compte de demonstration: entre 1030 et 1920 px de
 * fenetre, la colonne de l'anneau faisait 272 px, une rangee de legende sur une seule
 * ligne laissait 56 px au nom, et "Residence principale" en demande 133. Elargir la
 * colonne reglait le nom mais faisait tomber la bande de 62,6/37,4 a 51,6/48,4 a
 * 1280 px; donner sa ligne au nom lui achete 200 px sans deplacer un pixel de la bande.
 *
 * jsdom ne met rien en page, donc aucun test ici ne peut mesurer une troncature. Ce
 * qu'il peut tenir, ce sont les deux formes dont la mesure decoulait: que le nom n'a
 * pas de voisin sur sa ligne, et que le plancher de la colonne de l'anneau est reste
 * celui d'avant. Une regression casserait l'une ou l'autre.
 */
describe('the name of a share and the band that carries it', () => {
  it('gives the name a line of its own, with neither the share nor the amount beside it', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf(THREE_ACCOUNTS, 'investissement')} />,
    );

    const row = container.querySelector('li');
    const name = row!.querySelector('[title="Compte-titres"]')!;
    const share = [...row!.querySelectorAll('span')].find((s) => s.textContent === '50,0 %')!;

    // Le nom et le pourcentage ne partagent plus de parent: ce sont deux lignes.
    expect(name.parentElement).not.toBe(share.parentElement);
    // Et le nom est un bloc, donc il prend toute la largeur que la colonne lui laisse.
    expect(name.className).toContain('block');
    expect(name.className).not.toContain('flex-1');
  });

  it("leaves the ring's column at the floor it had", () => {
    // `import.meta.url` est une url http sous jsdom, que readFileSync refuse: le meme
    // detour que CodeField.test.tsx, qui lit index.css depuis la racine de l'app.
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/accounts/DetailRows.tsx'),
      'utf8',
    );

    // Le prix de la premiere moitie, s'il fallait la payer en largeur: 22rem, mesure.
    expect(source).toContain('grid-cols-[minmax(0,3fr)_minmax(17rem,1fr)]');
  });
});
