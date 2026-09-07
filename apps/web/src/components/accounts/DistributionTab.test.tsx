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
    name: 'PEA Boursobank',
    type: 'pea',
    institution: 'Boursobank',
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
    openedAtRemovalStrandsProperty: false,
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
    name: 'iShares Core MSCI World',
    ticker: 'IWDA.AS',
    isin: null,
    kind: 'etf',
    accountId: 'acc-1',
    accountName: 'PEA Boursobank',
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

/** Trois comptes d'une meme categorie, du plus gros au plus petit une fois tries. */
const THREE_ACCOUNTS = [
  account({}),
  account({ id: 'acc-2', name: 'Linxea AV', type: 'av', valueEur: '2000.00' }),
  account({ id: 'acc-3', name: 'Compte-titres', type: 'cto', valueEur: '10000.00' }),
];

describe("La distribution d'une categorie", () => {
  const THREE = THREE_ACCOUNTS;

  it('donne une part a chaque compte, et le total dont ces parts sont des parts', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf(THREE, 'investissement')} />,
    );

    expect(arcs(container)).toHaveLength(3);
    // 10 000 / 20 000, 8 000 / 20 000, 2 000 / 20 000, plus grosse part en tete.
    expect(
      [...container.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ')),
    ).toEqual(['Compte-titres50,0 %10 k €', 'PEA Boursobank40,0 %8 k €', 'Linxea AV10,0 %2 k €']);
    expect(text(container)).toContain('20 k €');
  });

  it('peint les parts dans la couleur de la categorie, en nuances', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf(THREE, 'investissement')} />,
    );

    // La meme teinte que la carte de la categorie et que les pastilles de l'onglet
    // Lignes: une part violette a cote d'un point vert serait deux systemes de
    // couleur pour un meme compte.
    const drawn = arcs(container);
    expect(drawn.map((a) => a.fill)).toEqual([
      'var(--c-equities)',
      'var(--c-equities)',
      'var(--c-equities)',
    ]);
    // Et trois nuances distinctes, decroissantes comme la legende.
    expect(drawn[0]!.opacity).toBe(1);
    expect(drawn[0]!.opacity).toBeGreaterThan(drawn[1]!.opacity);
    expect(drawn[1]!.opacity).toBeGreaterThan(drawn[2]!.opacity);
  });

  /**
   * Le disque plein est la reponse, pas une reponse manquante.
   *
   * Une phrase remplacait ce camembert, au motif qu un disque d une seule part
   * n apprend rien. Il apprend le compte: d un coup d oeil, le lecteur voit qu il n a
   * qu un compte ouvert dans cette categorie, et il le voit dans la meme forme qu il
   * lit ailleurs plutot qu en lisant un paragraphe.
   */
  it('dessine le disque plein d un seul compte plutot que d ecrire une phrase', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf([account({})], 'investissement')} />,
    );

    const drawn = arcs(container);
    expect(drawn.length).toBe(1);
    expect(drawn[0]!.fill).toBe('var(--c-equities)');
    expect(drawn[0]!.opacity).toBe(1);
    // Et la legende dit de qui est le disque, et qu il en fait la totalite.
    expect(text(container)).toContain('PEA Boursobank');
    expect(text(container)).toContain('100');
  });

  /**
   * L'anneau est cache aux technologies d'assistance parce que la legende dit deja tout
   * ce qu il montre, en mots et en chiffres. recharts, lui, pose un `tabindex="0"` sur le
   * `<svg>` qu il dessine et un autre sur le groupe des parts: la tabulation s arretait
   * deux fois sur une image dont le lecteur d ecran a appris qu elle n existe pas, donc
   * elle n annoncait rien du tout. Mesure par `tools/a11y.mjs` sur les 47 pages, ou c est
   * le seul graphique dans ce cas.
   */
  it('ne met aucun morceau de l anneau cache dans l ordre de tabulation', () => {
    const { container } = renderCard(
      <CategoryDistribution group={groupOf(THREE, 'investissement')} />,
    );

    const ring = container.querySelector('[aria-hidden="true"]')!;
    const marked = [...ring.querySelectorAll('[tabindex]')];
    // Les deux que recharts pose lui-meme, au moins: le `<svg>` et le groupe des parts.
    expect(marked.length).toBeGreaterThanOrEqual(2);
    expect(marked.map((el) => el.getAttribute('tabindex'))).toEqual(
      Array(marked.length).fill('-1'),
    );
  });

  it('ne dessine rien quand aucun compte de la categorie ne pese', () => {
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

  it('garde un compte a decouvert hors du cercle, nomme et avec son vrai montant', () => {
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
    // Aucune part negative n'est annoncee: 3 000 est le denominateur des deux arcs.
    expect(text(container)).not.toContain('-16');
  });
});

describe('La distribution des passifs', () => {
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

  it('rapporte chaque dette au total du, et dit que ce ne sont pas des parts d actifs', () => {
    const { container } = renderCard(<CategoryDistribution group={groupOf(DEBTS, 'passif')} />);

    expect(arcs(container)).toHaveLength(2);
    expect(
      [...container.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ')),
    ).toEqual(['Prêt immobilier80,0 %120 k €', 'Prêt studio20,0 %30 k €']);
    expect(text(container)).toContain('Une part de camembert ne peut pas être négative');
    expect(text(container)).toContain('150 k €');
  });

  it('emprunte la teinte que la carte Passifs porte deja', () => {
    const { container } = renderCard(<CategoryDistribution group={groupOf(DEBTS, 'passif')} />);

    expect(arcs(container).map((a) => a.fill)).toEqual([
      'var(--c-liability)',
      'var(--c-liability)',
    ]);
  });
});

describe("La distribution d'un compte", () => {
  /** La meme reponse un niveau plus bas: une seule ligne se dessine, elle aussi. */
  it('dessine le disque plein d une seule ligne', async () => {
    get.mockResolvedValue(positions([line({})]));
    const { container } = renderCard(<AccountDistribution account={account({})} />);
    await settle();

    expect(arcs(container)).toHaveLength(1);
    expect(arcs(container)[0]!.opacity).toBe(1);
    expect(text(container)).toContain('iShares Core MSCI World');
  });

  it('ne repartit que les lignes de ce compte-la', async () => {
    get.mockResolvedValue(
      positions([
        line({}),
        line({ id: 'pos-2', name: 'Air Liquide', value: 2000 }),
        // La ligne d'un autre compte, qui ne doit peser dans aucune part ici.
        line({ id: 'pos-3', name: 'Bitcoin', accountId: 'acc-9', value: 50000 }),
      ]),
    );
    const { container } = renderCard(<AccountDistribution account={account({})} />);
    await settle();

    expect(arcs(container)).toHaveLength(2);
    expect(text(container)).toContain('Air Liquide');
    expect(text(container)).not.toContain('Bitcoin');
    // La classe d'actifs du compte, qui est la pastille de sa ligne un niveau au-dessus.
    expect(arcs(container)[0]!.fill).toBe('var(--c-equities)');
  });

  it('nomme une ligne sans cours au lieu de la faire disparaitre du total', async () => {
    get.mockResolvedValue(
      positions([
        line({}),
        line({ id: 'pos-2', name: 'Air Liquide', value: 2000 }),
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

  // Les especes sont une part comme une autre depuis qu elles sont dans l anneau: la
  // somme des arcs fait le montant que le titre annonce, ce que la note d omission
  // disait justement ne pas etre le cas.
  it('donne aux especes du PEA leur part dans l anneau, et ne previent plus de rien', async () => {
    get.mockResolvedValue(
      positions([line({}), line({ id: 'pos-2', name: 'Air Liquide', value: 2000 })]),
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

  // Une poche vide n a pas de part: un arc de zero degre est un arc que personne ne voit
  // et une entree de legende que personne ne peut lire.
  it('ne dessine aucune part pour une poche vide', async () => {
    get.mockResolvedValue(
      positions([line({}), line({ id: 'pos-2', name: 'Air Liquide', value: 2000 })]),
    );
    const { container } = renderCard(
      <AccountDistribution account={account({ balanceAsOf: '2026-07-31', cashEur: '0.00' })} />,
    );
    await settle();

    expect(arcs(container)).toHaveLength(2);
    expect(text(container)).not.toContain('Espèces');
  });

  // La meme phrase sur une enveloppe qui n a pas de poche: le solde d une assurance-vie
  // est un solde saisi et rien d autre, et l appeler especes serait une invention.
  it('parle de solde saisi la ou le compte ne porte pas de poche d especes', async () => {
    get.mockResolvedValue(
      positions([line({}), line({ id: 'pos-2', name: 'Air Liquide', value: 2000 })]),
    );
    const { container } = renderCard(
      <AccountDistribution account={account({ type: 'av', balanceAsOf: '2026-07-31' })} />,
    );
    await settle();

    expect(text(container)).toContain('un solde saisi à la main');
  });

  it('replie la queue du classement plutot que de peindre vingt nuances', async () => {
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
describe("Le nom d'une part et la bande qui la porte", () => {
  it('donne au nom une ligne pour lui seul, sans le pourcentage ni le montant a cote', () => {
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

  it("laisse la colonne de l'anneau au plancher qu'elle avait", () => {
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
