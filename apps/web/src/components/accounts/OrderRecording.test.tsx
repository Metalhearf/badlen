import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const get = vi.fn();
const post = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    patch: vi.fn(),
    del: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const { MovementsTab } = await import('./MovementsTab');
type AccountRow = import('../../lib/accounts').AccountRow;
type PositionRow = import('../../lib/positions').PositionRow;
const i18n = (await import('../../i18n')).default;

/**
 * Enregistrer un ordre daté depuis l'onglet Mouvements du compte.
 *
 * C'était le seul geste du produit qui n'existait qu'à un endroit : le fil des lots, au
 * fond du panneau qu'ouvrait le nom d'une ligne. Tant qu'il vivait là, le panneau devait
 * exister. Ce fichier tient la porte qui l'en a sorti, et les quatre choses qui décident
 * qu'elle vaut celle qu'elle remplace :
 *
 *  - la ligne se choisit, puisque cet écran ne la connaît pas ;
 *  - ce que la ligne porte est à l'écran avant et après l'écriture, sans quoi un ordre
 *    s'enregistrerait à l'aveugle -- c'est la seule chose que le déplacement pouvait
 *    perdre ;
 *  - la bascule du premier lot est annoncée là où elle va se produire ;
 *  - un compte sans aucune ligne le dit et mène là où on en crée une, plutôt que d'ouvrir
 *    une liste vide.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** Les deux champs d'un compte que cet onglet lit, plus le nom qu'il montre. */
function account(over: Partial<AccountRow> = {}): AccountRow {
  return {
    id: 'acc-1',
    name: 'PEA Parquet Direct',
    type: 'pea',
    archived: false,
    ...over,
  } as AccountRow;
}

/** Une ligne du compte, telle que GET /positions la rend. */
function line(over: Partial<PositionRow> = {}): PositionRow {
  return {
    id: 'h1',
    name: 'Mappemonde Actions',
    ticker: 'CW8',
    isin: 'ZZTESTETF018',
    kind: 'etf',
    accountId: 'acc-1',
    accountName: 'PEA Parquet Direct',
    accountType: 'pea',
    accountOpenedAt: null,
    quantity: 100,
    quantityFromLots: false,
    costBasis: 15000,
    costBasisUnit: 150,
    price: 200,
    value: 20000,
    priceDate: '2026-08-14',
    worthlessAt: null,
    quoteCurrency: null,
    weight: 100,
    gainAbs: 5000,
    gainPct: 33.33,
    feesTotal: null,
    feesFromLots: false,
    spark: [19000, 20000],
    editable: {
      quantity: '100',
      costBasis: '15000.00',
      feesTotal: null,
      ter: null,
      worthlessAt: null,
      entryDate: null,
    },
    ...over,
  } as PositionRow;
}

/** Un mois d'ordres, qui est ce qu'un PEA ramène. */
const MONTHS = {
  total: 1,
  months: [
    {
      month: '2026-08',
      cashNet: null,
      invested: '250.00',
      earned: null,
      movements: [
        {
          kind: 'lot',
          id: 'lot-1',
          date: '2026-08-01',
          label: 'Mappemonde Actions',
          amount: '250.00',
          accountId: 'acc-1',
          accountName: 'PEA Parquet Direct',
          side: 'buy',
          quantity: '2.5',
          unitPrice: '100.00',
          fee: null,
          holdingId: 'h1',
          perfSince: 12.34,
        },
      ],
    },
  ],
};

/**
 * L'état du serveur pour un rendu : les mouvements du périmètre, et les lignes que
 * /positions rend. `lines` est une fonction, parce que la deuxième lecture n'est pas la
 * première : c'est elle qui porte la conséquence de l'écriture.
 */
function serve({
  lines,
  months = MONTHS,
}: {
  lines: () => PositionRow[];
  months?: typeof MONTHS | { total: number; months: [] };
}) {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/movements')) return Promise.resolve(months);
    if (path === '/positions') return Promise.resolve({ positions: lines() });
    return Promise.resolve([]);
  });
}

function renderTab(accounts: AccountRow[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <MovementsTab accounts={accounts} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function click(name: RegExp | string) {
  await act(async () => {
    screen.getByRole('button', { name }).click();
  });
  await settle();
}

/** Ce qu'un lecteur fait : ouvrir la porte d'enregistrement de l'onglet. */
async function openDialog(accounts: AccountRow[] = [account()]) {
  renderTab(accounts);
  await settle();
  await click('Enregistrer un ordre');
  return screen.getByRole('dialog');
}

/** Un des cinq champs de l'ordre, par son identifiant et non par son libellé. */
function orderField(id: string): HTMLInputElement {
  const found = document.getElementById(`lot-add-${id}`);
  expect(found).toBeTruthy();
  return found as HTMLInputElement;
}

/** Les cinq valeurs d'un ordre du 12 mars 2026, saisies comme un lecteur les tape. */
function fillOrder() {
  fireEvent.change(orderField('date'), { target: { value: '12/03/2026' } });
  fireEvent.change(orderField('quantity'), { target: { value: '12' } });
  fireEvent.change(orderField('unit-price'), { target: { value: '190' } });
}

describe('la porte d enregistrement vit sur l onglet Transactions', () => {
  it('est offerte sur un compte qui porte des lignes', async () => {
    serve({ lines: () => [line()] });
    renderTab([account()]);
    await settle();

    expect(screen.getByRole('button', { name: 'Enregistrer un ordre' })).toBeTruthy();
  });

  it('n est pas offerte sur un livret, qui ne porte aucun ordre', async () => {
    serve({ lines: () => [] });
    renderTab([account({ type: 'savings' })]);
    await settle();

    expect(screen.queryByRole('button', { name: 'Enregistrer un ordre' })).toBeNull();
    // Et /positions n'est pas demandé du tout : ce serait un portefeuille chargé pour rien.
    expect(get.mock.calls.flat()).not.toContain('/positions');
  });

  it('partage sa rangee avec la sortie vers le registre des operations', async () => {
    // Les deux contrôles de l'en-tête de cet onglet, et ils ne se disputent pas la place :
    // la sortie à gauche, l'enregistrement à droite. Sur un compte les deux existent, et le
    // rebasage qui les a réunis est ce que cette assertion tient.
    serve({ lines: () => [line()] });
    renderTab([account()]);
    await settle();

    const row = screen.getByRole('button', { name: 'Enregistrer un ordre' }).parentElement!;
    expect(row.querySelector('a')?.textContent).toContain('Toutes les opérations');
  });

  it('est offerte alors que le compte n a encore aucun mouvement', async () => {
    // Le cas qui compte le plus : une ligne saisie à la main, aucun ordre, donc l'onglet
    // est vide. C'est là que le premier ordre attend, et une porte écrite à l'intérieur de
    // la liste aurait manqué à cet écran-là.
    serve({ lines: () => [line()], months: { total: 0, months: [] } });
    renderTab([account()]);
    await settle();

    expect(screen.getByRole('button', { name: 'Enregistrer un ordre' })).toBeTruthy();
  });
});

describe('enregistrer un ordre depuis cet onglet', () => {
  it('ecrit sur la route des lots de la ligne choisie, valeurs telles que tapees', async () => {
    serve({ lines: () => [line()] });
    post.mockResolvedValue({});
    await openDialog();

    fillOrder();
    await click("Enregistrer l'ordre");

    expect(post).toHaveBeenCalledWith('/positions/h1/lots', {
      date: '2026-03-12',
      side: 'buy',
      quantity: '12',
      unitPrice: '190',
      fee: null,
    });
    expect(screen.getByRole('status').textContent).toContain('Ordre enregistré');
  });

  it('choisit la ligne parmi celles du compte, et ecrit sur celle-la', async () => {
    serve({
      lines: () => [line(), line({ id: 'h2', name: 'Mappemonde Tech', ticker: 'MPTQ' })],
    });
    post.mockResolvedValue({});
    const dialog = await openDialog();

    await act(async () => {
      within(dialog).getByRole('button', { name: 'Ligne' }).click();
    });
    await act(async () => {
      screen.getByRole('option', { name: 'Mappemonde Tech' }).click();
    });
    fillOrder();
    await click("Enregistrer l'ordre");

    expect(post.mock.calls[0]![0]).toBe('/positions/h2/lots');
  });

  it('nomme le compte dans la liste quand le perimetre en porte plusieurs', async () => {
    // Sur une catégorie, deux lignes du même fonds ne se distinguent que par leur compte.
    serve({
      lines: () => [
        line(),
        line({
          id: 'h2',
          accountId: 'acc-2',
          accountName: 'CTO Parquet Direct',
          accountType: 'cto',
        }),
      ],
    });
    const dialog = await openDialog([
      account(),
      account({ id: 'acc-2', name: 'CTO Parquet Direct', type: 'cto' }),
    ]);

    expect(within(dialog).getByRole('button', { name: 'Ligne' }).textContent).toContain(
      'PEA Parquet Direct',
    );
  });

  it('refuse une date incomplete sans rien envoyer, la ou le lecteur regarde', async () => {
    serve({ lines: () => [line()] });
    await openDialog();

    fireEvent.change(orderField('date'), { target: { value: '12/03' } });
    fireEvent.change(orderField('quantity'), { target: { value: '12' } });
    fireEvent.change(orderField('unit-price'), { target: { value: '190' } });
    await click("Enregistrer l'ordre");

    expect(post).not.toHaveBeenCalled();
    // Le refus ne prescrit plus de notation: la boite les prend toutes.
    expect(screen.getByRole('alert').textContent).toMatch(/n'a pas été comprise/);
  });
});

/**
 * Ce que le lecteur lit en retour, qui est la seule chose que le déménagement pouvait
 * perdre : le fil des lots donnait les trois chiffres gratuitement en se tenant au-dessus
 * d'eux.
 */
describe('ce que porte la ligne est a l ecran, avant et apres', () => {
  it('montre la quantite, l investi et les frais de la ligne choisie', async () => {
    serve({ lines: () => [line({ feesTotal: 24 })] });
    const dialog = await openDialog();
    const said = dialog.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain('Ce que porte cette ligne');
    expect(said).toContain('100');
    expect(said).toContain('15 000,00 €');
    expect(said).toContain('24,00 €');
  });

  it('relit la quantite de la ligne apres l ecriture', async () => {
    // La réponse de /positions change dès que l'ordre est parti, comme le serveur le fera :
    // 100 parts saisies à la main, puis 12 parts décidées par le seul ordre daté.
    let recorded = false;
    serve({
      lines: () => (recorded ? [line({ quantity: 12, quantityFromLots: true })] : [line()]),
    });
    post.mockImplementation(() => {
      recorded = true;
      return Promise.resolve({});
    });
    const dialog = await openDialog();
    expect(dialog.textContent?.replace(/\s+/g, ' ')).toContain('100');

    fillOrder();
    await click("Enregistrer l'ordre");

    const said = screen.getByRole('dialog').textContent?.replace(/\s+/g, ' ') ?? '';
    expect(said).toContain('12');
    expect(said).not.toMatch(/Ce que porte cette ligne (.*)100/);
  });
});

describe('la bascule du premier lot est annoncee ici aussi', () => {
  it('previent, tant que la quantite de la ligne est celle qui a ete saisie', async () => {
    serve({ lines: () => [line()] });
    const dialog = await openDialog();
    const said = dialog.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain('Dès votre premier lot');
    // La quantité annoncée est celle de la ligne, et non celle de l'ordre en cours de saisie.
    expect(said).toContain('(100)');
  });

  it('ne previent plus quand les lots decident deja de la quantite', async () => {
    serve({ lines: () => [line({ quantity: 12, quantityFromLots: true })] });
    const dialog = await openDialog();

    expect(dialog.textContent).not.toContain('Dès votre premier lot');
  });
});

describe('un perimetre sans aucune ligne', () => {
  it('ne dit pas qu il n y en a aucune tant que la reponse est sur le fil', async () => {
    // Les deux phrases sont opposées : « ce compte ne porte aucune ligne » sur un compte qui
    // en porte douze est une phrase sur laquelle le lecteur agirait.
    get.mockImplementation((path: string) => {
      if (path.startsWith('/movements')) return Promise.resolve(MONTHS);
      if (path === '/positions') return new Promise(() => {});
      return Promise.resolve([]);
    });
    renderTab([account()]);
    await settle();
    await click('Enregistrer un ordre');

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toContain('un ordre se date sur une ligne');
    expect(dialog.textContent).toContain('Chargement');
    expect(within(dialog).queryByRole('link')).toBeNull();
  });

  it('dit pourquoi il n y a rien a choisir, et mene la ou une ligne se cree', async () => {
    serve({ lines: () => [], months: { total: 0, months: [] } });
    const dialog = await openDialog();

    expect(dialog.textContent).toContain('un ordre se date sur une ligne');
    const way = within(dialog).getByRole('link', {
      name: 'Ajouter une ligne dans PEA Parquet Direct',
    });
    // Le formulaire que l'onglet Lignes de ce compte propose déjà, avec le compte choisi :
    // une seule porte dans le produit crée une ligne.
    expect(way.getAttribute('href')).toBe('/ajouter/titres?account=acc-1');
    // Et aucun champ d'ordre, puisqu'il n'y aurait rien à quoi le rattacher.
    expect(document.getElementById('lot-add-date')).toBeNull();
  });
});
