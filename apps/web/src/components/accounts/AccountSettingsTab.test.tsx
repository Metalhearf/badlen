import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api')>('../../lib/api');
  return {
    ...actual,
    api: { get: (path: string) => get(path), post: vi.fn(), patch, del: vi.fn() },
  };
});

const { AccountSettingsTab } = await import('./AccountSettingsTab');
const i18n = (await import('../../i18n')).default;

/**
 * The day an envelope was opened, as the Réglages tab lets it be stated.
 *
 * This card writes to the account and the column it writes is the one the Fiscalité tab
 * computes a threshold from, so what is held here is what it refuses to send, and that it
 * says so. The refusal that matters most is the empty one: `DateField` answers `''` for
 * anything it cannot parse, the route reads `''` as "erase this column", and a press of
 * Enregistrer halfway through typing therefore wiped a date nobody meant to touch --
 * silently, since nothing read the answer either.
 *
 * Clearing on purpose is still reachable, by its own button, and that is asserted too: a
 * refusal that also removes the way out would make the first typo permanent.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  get.mockReset();
  patch.mockReset();
  patch.mockResolvedValue({});
  get.mockImplementation((path: string) => {
    if (path === '/positions') return Promise.resolve({ positions: [] });
    if (path.endsWith('/contributions/estimate')) {
      return Promise.resolve({
        amountEur: '0.00',
        orders: 0,
        otherCurrencyOrders: 0,
        from: null,
        to: null,
      });
    }
    return Promise.resolve([]);
  });
});

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'Linxea Spirit 2',
    type: 'av',
    institution: 'Linxea',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '30000.00',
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
    contributionsEur: null,
    contributionsStatedAt: null,
    unpricedHoldings: 0,
    pricedHoldings: 0,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountSettingsTab account={account(over) as never} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** react-query settles on a macrotask, which `act` alone never lets through. */
async function settle() {
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/** The card, by the heading it leads with: this tab draws five of them. */
function card() {
  return screen.getByRole('heading', { name: "Date d'ouverture" }).closest('.rounded-card')!;
}

const field = () => document.querySelector('#opened-acc-1') as HTMLInputElement | null;

/** Type into the date field the way a reader does: day, month, year, in that order. */
async function type(value: string) {
  await act(async () => {
    fireEvent.change(field()!, { target: { value } });
  });
}

async function save() {
  await act(async () => {
    fireEvent.click(within(card() as HTMLElement).getByRole('button', { name: 'Enregistrer' }));
  });
  await settle();
}

describe("la date d'ouverture d'une enveloppe", () => {
  it('envoie la date saisie sur la route du compte', async () => {
    renderTab();
    await settle();

    await type('12/07/2019');
    await save();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '2019-07-12' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('enregistrée');
  });

  /**
   * Le defaut que ce fichier existe pour tenir.
   *
   * Un champ a moitie tape rend la meme chaine vide qu'un champ efface, et la route lit
   * la chaine vide comme « efface cette colonne ». Enregistrer a ce moment-la effacait
   * la date, sans un mot, et avec elle le seuil que la carte Fiscalite en tire.
   *
   * Ce que le champ AFFICHE alors n'est pas assere ici, et c'est delibere: `DateField`
   * reprend son texte de la valeur qu'il vient de rendre, donc une saisie devenue
   * impossible a lire le vide sous les doigts du lecteur. C'est le comportement de ce
   * composant partage, sur toutes ses pages, et il n'appartient pas a cette carte.
   */
  it('refuse une date vide au lieu de l effacer en silence', async () => {
    renderTab({ openedAt: '2019-07-12' });
    await settle();

    await type('12/07');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain('date complète');
  });

  it('refuse un jour qui n existe pas au calendrier', async () => {
    renderTab();
    await settle();

    // 2026 n'est pas bissextile: `new Date` roulerait ce jour au 1er mars.
    await type('29/02/2026');
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain("n'existe pas");
  });

  it('refuse une date a venir, dont aucune maturite ne peut se compter', async () => {
    renderTab();
    await settle();

    const next = new Date();
    next.setFullYear(next.getFullYear() + 1);
    await type(`01/01/${next.getFullYear() + 1}`);
    await save();

    expect(patch).not.toHaveBeenCalled();
    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain('futur');
  });

  /* Refuser le vide sans laisser d autre porte rendrait la premiere faute de frappe
     definitive. Le geste existe, il est nomme, et il n est offert que quand il y a
     quelque chose a reprendre. */
  it('retire la date par un geste qui le dit, et seulement s il y en a une', async () => {
    const { unmount } = renderTab();
    await settle();
    expect(
      within(card() as HTMLElement).queryByRole('button', { name: 'Retirer la date' }),
    ).toBeNull();
    unmount();

    renderTab({ openedAt: '2019-07-12' });
    await settle();
    await act(async () => {
      fireEvent.click(
        within(card() as HTMLElement).getByRole('button', { name: 'Retirer la date' }),
      );
    });
    await settle();

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { openedAt: '' });
    expect(within(card() as HTMLElement).getByRole('status').textContent).toContain('retirée');
  });

  /* Un compte archive se lit et ne s ecrit plus, ce que la carte du plafond juste
     au-dessus applique deja. La date reste lisible: la lire n est pas l ecrire. */
  it('n offre pas le champ sur un compte archive, mais montre ce qu il porte', async () => {
    renderTab({ archived: true, openedAt: '2019-07-12' });
    await settle();

    expect(field()).toBeNull();
    const shown = card() as HTMLElement;
    expect(within(shown).queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(within(shown).queryByRole('button', { name: 'Retirer la date' })).toBeNull();
    expect(shown.textContent).toContain('2019');
  });

  /**
   * La note de bas d onglet ne promet pas une carte que le compte ne porte pas.
   *
   * Elle enumerait ce que l onglet rassemble -- « la fiche, le plafond de versements, les
   * taux d imposition, les frais... » -- et deux de ces cartes ont une garde par type: un
   * livret n a ni plafond ni taux, et lisait donc une liste de six cartes sous les quatre
   * qu il porte. Elle dit maintenant la regle au lieu de la liste.
   */
  it('ne promet pas sur un livret les cartes qu un livret ne porte pas', async () => {
    renderTab({ type: 'savings', name: 'Livret A' });
    await settle();

    const note = [...document.querySelectorAll('p')]
      .map((n) => n.textContent ?? '')
      .find((t) => t.startsWith('Tout ce qui se règle'))!;
    expect(note).toBeTruthy();
    // Les deux cartes absentes ne sont nommees que comme absentes, jamais promises.
    expect(note).not.toMatch(/est ici[^.]*plafond/);
    expect(note).not.toMatch(/est ici[^.]*taux d'imposition/);
    // Et elles sont bien absentes de l'onglet.
    expect(screen.queryByRole('heading', { name: 'Plafond de versements' })).toBeNull();
    expect(screen.queryByRole('heading', { name: "Taux d'imposition" })).toBeNull();
  });

  /* Une ecriture qui echoue sans rien dire se lit comme une ecriture qui a marche: le
     champ montre ce qui a ete tape dans les deux cas. */
  it('dit ce que la route a refuse', async () => {
    const { ApiError } = await import('../../lib/api');
    patch.mockRejectedValue(new ApiError(400, 'La date est invalide.'));
    renderTab();
    await settle();

    await type('12/07/2019');
    await save();

    expect(within(card() as HTMLElement).getByRole('alert').textContent).toContain(
      'La date est invalide.',
    );
  });
});
