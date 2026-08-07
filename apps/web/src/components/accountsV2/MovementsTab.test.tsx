import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const get = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: vi.fn(),
    del: (path: string) => del(path),
  },
  ApiError: class extends Error {},
}));

const { MovementsTab } = await import('./MovementsTab');
type AccountRow = import('../../lib/accounts').AccountRow;
const { monthHeading } = await import('../../lib/movements');
const i18n = (await import('../../i18n')).default;

/**
 * L'onglet Transactions d'une categorie et d'un compte.
 *
 * What is under test is the three decisions this tab makes, because each of them shows on
 * screen and each could have been made the other way:
 *
 *  - both natures of movement are drawn, and each says what it is rather than borrowing the
 *    other's shape: a purchase has no sign and a cash flow does;
 *  - the percentage is on a purchase and on nothing else, and there is no column for it;
 *  - a cash flow is corrected here behind a confirmation, an order is corrected on its line.
 *
 * The month figures are asserted as coming from the answer rather than as computed here: an
 * amount summed in the browser is a cent waiting to be lost, so this screen must not be
 * doing it.
 */

/** The one field of an account row this tab reads. The rest of `AccountRow` is not its business. */
function account(id: string): AccountRow {
  return { id, name: id, type: 'checking' } as AccountRow;
}

function cash(over: Record<string, unknown> = {}) {
  return {
    kind: 'transaction',
    id: 'tx-1',
    date: '2026-08-26',
    label: 'Cinéma',
    amount: '-28.00',
    accountId: 'acc-1',
    accountName: 'Compte courant',
    currency: 'EUR',
    type: null,
    fee: null,
    tax: null,
    note: null,
    categoryId: 'cat-1',
    categoryName: 'Sorties culturelles',
    ...over,
  };
}

function lot(over: Record<string, unknown> = {}) {
  return {
    kind: 'lot',
    id: 'lot-1',
    date: '2026-08-01',
    label: 'MSCI World',
    amount: '250.00',
    accountId: 'acc-2',
    accountName: 'PEA',
    side: 'buy',
    quantity: '2.5',
    unitPrice: '100.00',
    fee: null,
    holdingId: 'line-1',
    perfSince: 12.34,
    ...over,
  };
}

/** An answer with one month of cash flows and one of orders, which is the general case. */
const BOTH = {
  total: 3,
  months: [
    {
      month: '2026-08',
      cashNet: '-28.00',
      invested: '250.00',
      movements: [cash(), lot()],
    },
    {
      month: '2026-07',
      cashNet: '2600.00',
      invested: null,
      movements: [cash({ id: 'tx-2', date: '2026-07-02', label: 'Salaire', amount: '2600.00' })],
    },
  ],
};

const CATEGORIES = [{ id: 'cat-1', name: 'Sorties culturelles', parentId: null }];
const ACCOUNT_CHOICES = [{ id: 'acc-1', name: 'Compte courant', archived: false }];

function answer(path: string) {
  if (path.startsWith('/movements')) return BOTH;
  if (path.startsWith('/categories')) return CATEGORIES;
  return ACCOUNT_CHOICES;
}

function renderTab(accounts: AccountRow[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/comptes-v2/courant/transactions']}>
        <Routes>
          <Route path="/comptes-v2/:category/:tab" element={<MovementsTab accounts={accounts} />} />
          {/* Where the correction of an order leads. Not drawn: what is asserted is the
              address this tab sends the reader to. */}
          <Route path="/positions" element={<p>positions</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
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

async function click(el: Element) {
  await act(async () => {
    fireEvent.click(el, { button: 0 });
  });
  await settle();
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

// Reinstated before every test and not once for the file: `clearAllMocks` forgets the calls
// and keeps the implementation, so a test that narrows the answer to make its own point was
// silently answering for every test after it.
beforeEach(() => {
  get.mockImplementation((path: string) => Promise.resolve(answer(path)));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('les mouvements arrivent separes en mois', () => {
  it('nomme chaque mois dans la langue du lecteur, du plus recent au plus ancien', async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    const months = [...document.querySelectorAll('h2')].map((h) => h.textContent);
    expect(months).toEqual(['Août 2026', 'Juillet 2026']);
  });

  it('demande le perimetre entier en une fois, quel que soit son ordre', async () => {
    renderTab([account('acc-2'), account('acc-1')]);
    await settle();

    const asked = get.mock.calls.map(([p]) => p).filter((p: string) => p.startsWith('/movements'));
    // One request for the whole set, and the ids sorted, so the order of the list above
    // this tab cannot mint a second cache entry for the same question.
    expect(asked).toEqual(['/movements?accounts=acc-1%2Cacc-2&limit=60']);
  });

  it('affiche les figures du mois telles que la reponse les donne', async () => {
    renderTab([account('acc-1')]);
    await settle();

    const august = document.querySelectorAll('section')[0]!;
    expect(august.textContent).toContain('-28,00');
    expect(august.textContent).toContain('250,00');
    // Juillet holds no order, so it states no sum invested rather than a zero.
    const july = document.querySelectorAll('section')[1]!;
    expect(july.textContent).toContain('Net');
    expect(july.textContent).not.toContain('Investi');
  });
});

describe('chaque nature de mouvement dit ce qu elle est', () => {
  it('un flux porte son libelle, sa date, sa categorie et son montant signe', async () => {
    renderTab([account('acc-1')]);
    await settle();

    const row = document.querySelectorAll('li')[0]!;
    expect(row.textContent).toContain('Cinéma');
    expect(row.textContent).toContain('Sorties culturelles');
    expect(row.textContent).toContain('-28,00');
    // Coloured by its own sign, which an order never is.
    expect(row.querySelector('.text-negative')).not.toBeNull();
  });

  it('un ordre porte son sens, sa quantite, son prix unitaire et son montant brut', async () => {
    renderTab([account('acc-2')]);
    await settle();

    const row = document.querySelectorAll('li')[1]!;
    expect(row.textContent).toContain('MSCI World');
    // Uppercased by CSS, so the text itself is the word as it is written.
    expect(row.textContent).toContain('Achat');
    expect(row.textContent).toContain('2,5 à 100,00');
    // Gross and unsigned: money moved into a position is not money gone.
    expect(row.textContent).toContain('250,00');
    expect(row.textContent).not.toContain('-250,00');
  });

  it('ne nomme le compte que si le perimetre en porte plusieurs', async () => {
    const { unmount } = renderTab([account('acc-1'), account('acc-2')]);
    await settle();
    expect(document.querySelectorAll('li')[0]!.textContent).toContain('Compte courant');

    unmount();
    renderTab([account('acc-1')]);
    await settle();
    expect(document.querySelectorAll('li')[0]!.textContent).not.toContain('Compte courant');
  });
});

describe('la performance est celle d un achat et de rien d autre', () => {
  it("porte le pourcentage sur l'achat et rien sur le flux a cote", async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    const [flow, order] = document.querySelectorAll('li');
    expect(order!.textContent).toContain('+12,3 %');
    // No dash, no empty cell: the row that cannot answer draws nothing at all.
    expect(flow!.textContent).not.toContain('%');
  });

  it('ne porte rien sur une vente', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith('/movements')
          ? {
              total: 1,
              months: [
                {
                  month: '2026-08',
                  cashNet: null,
                  invested: '-220.00',
                  movements: [lot({ side: 'sell', perfSince: null, amount: '220.00' })],
                },
              ],
            }
          : answer(path),
      ),
    );
    renderTab([account('acc-2')]);
    await settle();

    const row = document.querySelectorAll('li')[0]!;
    expect(row.textContent).toContain('Vente');
    expect(row.textContent).not.toContain('%');
  });

  it("explique le pourcentage une fois, et seulement s'il y a un ordre", async () => {
    const { unmount } = renderTab([account('acc-2')]);
    await settle();
    expect(screen.getAllByText(/dernier cours connu/)).toHaveLength(1);

    // A perimeter of cash flows alone never draws the sentence: there is nothing to explain.
    unmount();
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith('/movements')
          ? {
              total: 1,
              months: [
                { month: '2026-08', cashNet: '-28.00', invested: null, movements: [cash()] },
              ],
            }
          : answer(path),
      ),
    );
    renderTab([account('acc-1')]);
    await settle();
    expect(screen.queryByText(/dernier cours connu/)).toBeNull();
  });
});

describe('un flux se corrige ici, un ordre sur sa ligne', () => {
  it("ouvre le formulaire de l'operation sur l'operation cliquee", async () => {
    renderTab([account('acc-1')]);
    await settle();

    await click(screen.getByLabelText("Modifier l'opération Cinéma"));

    // The dialog the operations page already uses, prefilled from the row: the label is
    // what proves it opened on this operation rather than on a blank form.
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector<HTMLInputElement>('input[value="Cinéma"]')).not.toBeNull();
  });

  it('demande confirmation avant de supprimer, en nommant la ligne', async () => {
    renderTab([account('acc-1')]);
    await settle();

    await click(screen.getByLabelText("Supprimer l'opération Cinéma"));

    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('Supprimer cette opération ?');
    expect(dialog.textContent).toContain('Cinéma');
    // Nothing is sent while the question is on screen.
    expect(del).not.toHaveBeenCalled();

    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!);
    expect(del).toHaveBeenCalledWith('/transactions/tx-1');
  });

  it('envoie corriger un ordre la ou sa table de lots est', async () => {
    renderTab([account('acc-2')]);
    await settle();

    const link = screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/);
    expect(link.getAttribute('href')).toBe('/positions?ligne=line-1');
  });

  it("dit qu'un ordre sur aucune ligne ne mene nulle part, plutot que d'y mener", async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path.startsWith('/movements')
          ? {
              total: 1,
              months: [
                {
                  month: '2026-08',
                  cashNet: null,
                  invested: '250.00',
                  movements: [lot({ holdingId: null, label: null })],
                },
              ],
            }
          : answer(path),
      ),
    );
    renderTab([account('acc-2')]);
    await settle();

    const row = document.querySelectorAll('li')[0]!;
    expect(row.textContent).toContain('Titre inconnu');
    expect(row.textContent).toContain('Sur aucune ligne');
    expect(row.querySelector('a')).toBeNull();
  });
});

describe('la liste dit quand elle est bornee', () => {
  it('compte ce qui manque et va le chercher', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/movements') ? { ...BOTH, total: 412 } : answer(path)),
    );
    renderTab([account('acc-1')]);
    await settle();

    expect(screen.getByText(/3 mouvements affichés sur 412/)).not.toBeNull();

    await click(screen.getByText('Afficher plus de mois'));
    const asked = get.mock.calls.map(([p]) => p).filter((p: string) => p.startsWith('/movements'));
    expect(asked[asked.length - 1]).toBe('/movements?accounts=acc-1&limit=120');
  });

  it('ne propose rien quand tout est la', async () => {
    renderTab([account('acc-1')]);
    await settle();

    expect(screen.queryByText('Afficher plus de mois')).toBeNull();
  });

  it('un perimetre sans mouvement le dit plutot que de rester vide', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(path.startsWith('/movements') ? { total: 0, months: [] } : answer(path)),
    );
    renderTab([account('acc-1')]);
    await settle();

    expect(screen.getByText(/Aucun mouvement sur ce périmètre/)).not.toBeNull();
  });
});

describe('le mois en titre', () => {
  it('commence par une majuscule, parce que c est un titre et pas un morceau de phrase', () => {
    expect(monthHeading('2026-05')).toBe('Mai 2026');
    expect(monthHeading('2026-01')).toBe('Janvier 2026');
  });
});
