import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: (path: string) => del(path),
  },
  ApiError: class extends Error {},
}));

const { AccountContents } = await import('./AccountContents');
const i18n = (await import('../../i18n')).default;

/**
 * Le fil des lots, depuis la fiche du compte.
 *
 * Ajouter un ordre daté n'existe nulle part ailleurs dans l'application : c'est pour cette
 * seule raison que ce fil était resté sur /positions quand les quatre autres gestes sur une
 * ligne en sont partis. Il vit désormais sur le panneau de la ligne, dans l'onglet du
 * compte qui montre les lignes, et /positions ne l'offre plus. Ce fichier tient les quatre
 * choses qu'un lecteur fait du fil depuis cet endroit-là -- les voir, en ajouter un daté,
 * en corriger un, en supprimer un -- parce qu'en retirer une serait retirer la seule
 * manière de le faire.
 *
 * Et il tient la propriété qui donne son sens au fil : un lot est un ordre daté, pas une
 * correction de quantité, et la quantité de la ligne se déduit de ses lots dès qu'il y en a
 * un. Le panneau le dit avant (l'avertissement de bascule au-dessus du fil) et après (la
 * quantité devient une valeur lue au lieu d'un champ saisi).
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const ACCOUNT = {
  id: 'acc-1',
  name: 'PEA Bourse Direct',
  type: 'pea',
  institution: 'Bourse Direct',
  currency: 'EUR',
  iban: null,
  bic: null,
  assetClass: 'equities' as const,
  valueEur: '20000.00',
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
  priceAsOfByKind: {},
  balanceAsOf: null,
  cashEur: null,
  unpricedHoldings: 0,
  pricedHoldings: 1,
  foreignCurrency: [],
};

/** Une ligne du compte, telle que GET /positions la rend. */
function line(over: { quantity?: number; quantityFromLots?: boolean } = {}) {
  return {
    id: 'h1',
    name: 'Amundi MSCI World',
    ticker: 'CW8',
    isin: 'LU1681043599',
    kind: 'etf',
    accountId: 'acc-1',
    accountName: 'PEA Bourse Direct',
    accountType: 'pea',
    accountOpenedAt: null,
    quantity: over.quantity ?? 100,
    quantityFromLots: over.quantityFromLots ?? false,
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
    spark: [19000, 20000],
    editable: {
      quantity: '100',
      costBasis: '15000.00',
      feesTotal: null,
      ter: null,
      worthlessAt: null,
      entryDate: null,
    },
  };
}

/** Un ordre daté de cette ligne, tel que GET /positions/:id le rend. */
const LOT = {
  id: 'lot-1',
  date: '2026-03-12',
  type: 'buy',
  quantity: 12,
  unitPrice: 190,
  amount: 2280,
  fee: 2.5,
  perfSince: 5.26,
  editable: { quantity: '12', unitPrice: '190', fee: '2.50' },
};

/** L'état du serveur pour un rendu : la ligne, et les lots que sa fiche détaillée rend. */
function serve({
  lots,
  quantity = 100,
  quantityFromLots = false,
}: {
  lots: (typeof LOT)[];
  quantity?: number;
  quantityFromLots?: boolean;
}) {
  get.mockImplementation((path: string) => {
    if (path === '/positions') {
      return Promise.resolve({ positions: [line({ quantity, quantityFromLots })] });
    }
    if (path === '/positions/h1') return Promise.resolve({ history: [], lots });
    return Promise.resolve([]);
  });
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** Ce qu'un lecteur fait : ouvrir la ligne par son nom, depuis l'onglet des lignes. */
async function openLine() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountContents account={ACCOUNT as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await settle();
  await act(async () => {
    screen.getByRole('button', { name: /Ouvrir la ligne Amundi MSCI World/ }).click();
  });
  await settle();
  return screen.getByRole('dialog');
}

/**
 * Un des cinq champs d'un lot, par son identifiant.
 *
 * Par l'identifiant et non par le libellé : le panneau porte deux boîtes nommées Quantité
 * tant qu'aucun lot ne décide de la ligne, celle de la ligne et celle de l'ordre en cours
 * de saisie, et c'est exactement l'ambiguïté que la légende du groupe de champs lève pour
 * qui entend l'écran. Une requête par libellé choisirait l'une des deux au hasard.
 */
function lotField(id: string): HTMLInputElement {
  const found = document.getElementById(`lot-${id}`);
  expect(found).toBeTruthy();
  return found as HTMLInputElement;
}

/** Le jour d'un lot, écrit comme l'écran l'écrit : format long, faute de préférence. */
const LOT_DAY = '12 mars 2026';

/**
 * Le fil des lots seul, sans le formulaire de correction au-dessus de lui.
 *
 * Les deux sections du panneau portent un Enregistrer et un Supprimer, et ce sont deux
 * gestes différents : l'un enregistre la ligne et supprime la ligne, l'autre enregistre
 * un ordre et supprime un ordre. Une requête sur tout le panneau en trouve deux ; les
 * titres de section sont ce qui les sépare à l'écran, et ici aussi.
 */
function thread(): HTMLElement {
  return screen.getByRole('heading', { name: /Historique des lots/ }).closest('section')!;
}

describe('le fil des lots vit dans la fiche du compte', () => {
  it('montre les ordres dates de la ligne, ouverte depuis l onglet qui la liste', async () => {
    serve({ lots: [LOT], quantity: 12, quantityFromLots: true });
    const panel = await openLine();

    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(said).toContain('Historique des lots');
    // La ligne du lot, avec ce qui la compose : sa date, son sens, sa quantité, son prix.
    expect(said).toContain(LOT_DAY);
    expect(said).toContain('Achat');
    expect(within(panel).getByLabelText(`Corriger le lot du ${LOT_DAY}`)).toBeTruthy();
    expect(within(panel).getByLabelText(`Supprimer le lot du ${LOT_DAY}`)).toBeTruthy();
  });

  it('ajoute un ordre date, sur la route des lots de cette ligne', async () => {
    serve({ lots: [] });
    post.mockResolvedValue({});
    await openLine();

    fireEvent.change(lotField('date'), { target: { value: '12/03/2026' } });
    fireEvent.change(lotField('quantity'), { target: { value: '12' } });
    fireEvent.change(lotField('unit-price'), { target: { value: '190' } });
    await act(async () => {
      screen.getByRole('button', { name: 'Ajouter le lot' }).click();
    });

    expect(post).toHaveBeenCalledWith('/positions/h1/lots', {
      date: '2026-03-12',
      side: 'buy',
      quantity: '12',
      unitPrice: '190',
      fee: null,
    });
    expect(screen.getByRole('status').textContent).toContain('Lot ajouté');
  });

  it('corrige un ordre, prerempli avec les decimales stockees', async () => {
    serve({ lots: [LOT], quantity: 12, quantityFromLots: true });
    patch.mockResolvedValue({});
    await openLine();

    await act(async () => {
      screen.getByLabelText(`Corriger le lot du ${LOT_DAY}`).click();
    });
    // Le formulaire du bas sert la correction comme il sert l'ajout : ce sont les mêmes
    // cinq champs, et les valider deux fois serait deux occasions de les valider autrement.
    expect(lotField('quantity').value).toBe('12');
    expect(lotField('unit-price').value).toBe('190');

    fireEvent.change(lotField('unit-price'), { target: { value: '191.50' } });
    await act(async () => {
      within(thread()).getByRole('button', { name: 'Enregistrer' }).click();
    });

    expect(patch).toHaveBeenCalledWith(
      '/positions/h1/lots/lot-1',
      expect.objectContaining({ unitPrice: '191.50', quantity: '12' }),
    );
  });

  it('supprime un ordre, apres avoir demande', async () => {
    serve({ lots: [LOT], quantity: 12, quantityFromLots: true });
    del.mockResolvedValue({});
    await openLine();

    await act(async () => {
      screen.getByLabelText(`Supprimer le lot du ${LOT_DAY}`).click();
    });
    // La corbeille a demandé : rien n'est parti tant que la réponse n'est pas donnée.
    expect(del).not.toHaveBeenCalled();
    await act(async () => {
      within(thread()).getByRole('button', { name: 'Supprimer' }).click();
    });

    expect(del).toHaveBeenCalledWith('/positions/h1/lots/lot-1');
    expect(screen.getByRole('status').textContent).toContain('Lot supprimé');
  });
});

/**
 * Le lien entre un lot et la quantité de la ligne, qui est la propriété que le
 * déménagement devait préserver : un lot est un ordre daté, et la quantité de la ligne se
 * déduit de ses lots.
 */
describe('la quantite de la ligne suit ses lots, depuis ce panneau', () => {
  it('previent avant le premier lot que la quantite cessera d etre saisie', async () => {
    serve({ lots: [] });
    const panel = await openLine();
    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain('Dès votre premier lot');
    // La quantité annoncée est celle de la ligne, pas celle d'un ordre.
    expect(said).toContain('(100)');
    // Et tant qu'aucun lot n'existe, elle est bien un champ que l'on saisit.
    expect(
      screen.getByLabelText<HTMLInputElement>('Quantité', { selector: '#repair-quantity' }).value,
    ).toBe('100');
  });

  it('rend la quantite non saisissable des qu un lot la decide, et dit d ou elle vient', async () => {
    serve({ lots: [LOT], quantity: 12, quantityFromLots: true });
    const panel = await openLine();
    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';

    // Plus de champ Quantité dans la correction : la valeur est lue, et la phrase qui
    // l'explique désigne le fil juste en dessous.
    expect(screen.queryByLabelText('Quantité', { selector: '#repair-quantity' })).toBeNull();
    expect(said).toContain('Déduite des lots datés de cette ligne');
    expect(said).toContain('dans le fil de lots ci-dessous');
    // La quantité que les lots répondent, et non celle qui avait été saisie.
    expect(said).toContain('12');
    expect(said).toContain('Votre quantité saisie (100) est conservée');
  });
});
