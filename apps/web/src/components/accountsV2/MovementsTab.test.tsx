import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const get = vi.fn();
const patch = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: (path: string) => del(path),
  },
  ApiError: class extends Error {},
}));

const { MovementsTab } = await import('./MovementsTab');
type AccountRow = import('../../lib/accounts').AccountRow;
const { monthHeading } = await import('../../lib/movements');
const { formatDate } = await import('../../lib/prefs');
const i18n = (await import('../../i18n')).default;

/**
 * L'onglet Transactions d'une categorie et d'un compte.
 *
 * What is under test is the four decisions this tab makes, because each of them shows on
 * screen and each could have been made the other way:
 *
 *  - both natures of movement are drawn, and each says what it is rather than borrowing the
 *    other's shape: a purchase has no sign and a cash flow does;
 *  - the columns are the ones the perimeter has something to put in, so a current account
 *    draws no quantity and a PEA draws no dash where a category would;
 *  - the percentage is on a purchase and on nothing else;
 *  - both natures are corrected here, in a form that opens on the movement clicked, and
 *    neither sends the reader to another page to do it.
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
      earned: null,
      movements: [cash(), lot()],
    },
    {
      month: '2026-07',
      cashNet: '2600.00',
      invested: null,
      earned: null,
      movements: [cash({ id: 'tx-2', date: '2026-07-02', label: 'Salaire', amount: '2600.00' })],
    },
  ],
};

/** A perimeter of orders alone, which is what a PEA brings back. */
const ORDERS_ONLY = {
  total: 1,
  months: [{ month: '2026-08', cashNet: null, invested: '250.00', earned: null, movements: [lot()] }],
};

/** A perimeter of cash flows alone, which is what a current account brings back. */
const CASH_ONLY = {
  total: 1,
  months: [{ month: '2026-08', cashNet: '-28.00', invested: null, earned: null, movements: [cash()] }],
};

const CATEGORIES = [{ id: 'cat-1', name: 'Sorties culturelles', parentId: null }];
const ACCOUNT_CHOICES = [{ id: 'acc-1', name: 'Compte courant', archived: false }];

function answer(path: string) {
  if (path.startsWith('/movements')) return BOTH;
  if (path.startsWith('/categories')) return CATEGORIES;
  return ACCOUNT_CHOICES;
}

/** The movements answer narrowed to one shape, everything else left as it was. */
function movementsAre(body: unknown) {
  get.mockImplementation((path: string) =>
    Promise.resolve(path.startsWith('/movements') ? body : answer(path)),
  );
}

/**
 * jsdom lays nothing out, so every box measures zero and `useNarrowerThan` answers false.
 * This is the layout, exactly as `narrowRecords.test.tsx` supplies it for the three other
 * money tables of this app.
 */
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

/** A phone, and the content width a 1280px window leaves beside the sidebar. */
const PHONE = 390 - 32;
const DESKTOP = 1280 - 248 - 48;

let restore: (() => void) | null = null;

function renderTab(accounts: AccountRow[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/comptes-v2/courant/transactions']}>
        <Routes>
          <Route path="/comptes-v2/:category/:tab" element={<MovementsTab accounts={accounts} />} />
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

/** The movement rows, which are every row of a month band but the band itself. */
function rows(): HTMLTableRowElement[] {
  return [...document.querySelectorAll('tbody tr')].filter(
    (tr) => tr.querySelector('td') !== null,
  ) as HTMLTableRowElement[];
}

/** The column headers, in the order the reader reads them. */
function headers(): string[] {
  return [...document.querySelectorAll('thead th')].map((th) => th.textContent ?? '');
}

/** Non-breaking spaces are what fr-FR puts in a figure; nobody asserts against those. */
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u202f\u00a0]/g, ' ');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

// Reinstated before every test and not once for the file: `clearAllMocks` forgets the calls
// and keeps the implementation, so a test that narrows the answer to make its own point was
// silently answering for every test after it.
beforeEach(() => {
  get.mockImplementation((path: string) => Promise.resolve(answer(path)));
  restore = layOut(DESKTOP);
});

afterEach(() => {
  cleanup();
  restore?.();
  restore = null;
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

    // One table for the card, one band of rows per month: the months stay bands and the
    // column headers are written once.
    const august = document.querySelectorAll('tbody')[0]!;
    expect(plain(august.textContent)).toContain('-28,00');
    expect(plain(august.textContent)).toContain('250,00');
    // Juillet holds no order, so it states no sum invested rather than a zero.
    const july = document.querySelectorAll('tbody')[1]!;
    expect(july.textContent).toContain('Net');
    expect(july.textContent).not.toContain('Investi');
  });

  it('nomme le mois comme en-tete du groupe de lignes qu il ouvre', async () => {
    renderTab([account('acc-1')]);
    await settle();

    const band = document.querySelector('tbody th')!;
    expect(band.getAttribute('scope')).toBe('rowgroup');
    expect(band.textContent).toContain('Août 2026');
  });
});

describe('les colonnes sont celles que le perimetre peut remplir', () => {
  it('un compte de tresorerie ne dessine ni quantite ni prix unitaire', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();

    expect(headers()).toEqual(['Date', 'Libellé', 'Montant', 'Actions']);
  });

  it('un compte titres dessine la quantite, le prix unitaire et ce que l achat a fait depuis', async () => {
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();

    expect(headers()).toEqual([
      'Date',
      'Libellé',
      'Qté',
      'Prix unit.',
      'Montant',
      'Depuis',
      'Actions',
    ]);
  });

  it('une categorie mixte porte toutes les colonnes, et laisse vide ce qu un flux ne dit pas', async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    expect(headers()).toEqual([
      'Date',
      'Libellé',
      'Compte',
      'Qté',
      'Prix unit.',
      'Montant',
      'Depuis',
      'Actions',
    ]);
    // The cash flow leaves the three order columns empty rather than dashed: a dash in a
    // column of figures is read as a figure, and a payment has no quantity at all.
    const cells = [...rows()[0]!.querySelectorAll('td')].map((td) => td.textContent);
    expect(cells[3]).toBe('');
    expect(cells[4]).toBe('');
    expect(cells[6]).toBe('');
  });

  it('ne nomme le compte que si le perimetre en porte plusieurs', async () => {
    const { unmount } = renderTab([account('acc-1'), account('acc-2')]);
    await settle();
    expect(headers()).toContain('Compte');

    unmount();
    renderTab([account('acc-1')]);
    await settle();
    expect(headers()).not.toContain('Compte');
  });
});

describe('chaque nature de mouvement dit ce qu elle est', () => {
  it('un flux porte son libelle, sa date, sa categorie et son montant signe', async () => {
    renderTab([account('acc-1')]);
    await settle();

    const row = rows()[0]!;
    expect(row.textContent).toContain('Cinéma');
    expect(row.textContent).toContain('Sorties culturelles');
    expect(plain(row.textContent)).toContain('-28,00');
    // Coloured by its own sign, which an order never is.
    expect(row.querySelector('.text-negative')).not.toBeNull();
  });

  it('un ordre porte son sens, sa quantite, son prix unitaire et son montant brut', async () => {
    renderTab([account('acc-2')]);
    await settle();

    const row = rows()[1]!;
    expect(row.textContent).toContain('MSCI World');
    // Uppercased by CSS, so the text itself is the word as it is written.
    expect(row.textContent).toContain('Achat');
    const cells = [...row.querySelectorAll('td')].map((td) => plain(td.textContent));
    expect(cells).toContain('2,5');
    expect(cells.some((c) => c.includes('100,00'))).toBe(true);
    // Gross and unsigned: money moved into a position is not money gone.
    expect(plain(row.textContent)).toContain('250,00');
    expect(plain(row.textContent)).not.toContain('-250,00');
  });
});

describe('la performance est celle d un achat et de rien d autre', () => {
  it("porte le pourcentage sur l'achat et rien sur le flux a cote", async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    const [flow, order] = rows();
    expect(plain(order!.textContent)).toContain('+12,3 %');
    // No dash, no placeholder: the row that cannot answer leaves the cell empty.
    expect(flow!.textContent).not.toContain('%');
  });

  it('ne porte rien sur une vente, et ne dessine alors pas la colonne', async () => {
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: null,
          invested: '-220.00',
          earned: null,
          movements: [lot({ side: 'sell', perfSince: null, amount: '220.00' })],
        },
      ],
    });
    renderTab([account('acc-2')]);
    await settle();

    expect(rows()[0]!.textContent).toContain('Vente');
    expect(rows()[0]!.textContent).not.toContain('%');
    expect(headers()).not.toContain('Depuis');
  });

  it("explique le pourcentage une fois, et seulement s'il y a un ordre", async () => {
    const { unmount } = renderTab([account('acc-2')]);
    await settle();
    expect(screen.getAllByText(/dernier cours connu/)).toHaveLength(1);

    // A perimeter of cash flows alone never draws the sentence: there is nothing to explain.
    unmount();
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();
    expect(screen.queryByText(/dernier cours connu/)).toBeNull();
  });
});

describe('les deux natures se corrigent ici, et aucune ne renvoie ailleurs', () => {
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

  it('demande confirmation avant de supprimer une operation, en la nommant', async () => {
    renderTab([account('acc-1')]);
    await settle();

    await click(screen.getByLabelText("Supprimer l'opération Cinéma"));

    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('Supprimer cette opération ?');
    expect(dialog.textContent).toContain('Cinéma');
    // The two figures that say which row this is, beside the name that does not always.
    expect(dialog.textContent).toContain(formatDate('2026-08-26'));
    expect(plain(dialog.textContent)).toContain('-28,00 €');
    // The last screen before a deletion answers in a word, not in a glyph.
    expect([...dialog.querySelectorAll('button')].map((b) => b.textContent)).toContain('Supprimer');
    // Nothing is sent while the question is on screen.
    expect(del).not.toHaveBeenCalled();

    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!);
    expect(del).toHaveBeenCalledWith('/transactions/tx-1');
  });

  it('distingue deux operations de meme nom par leur date et leur montant', async () => {
    // The case the figures are there for: a month holding four "Virement" names four rows
    // the same, and the reader who clicked one bin too far down would read on this screen
    // exactly what they meant to delete. The date and the amount are what differ.
    movementsAre({
      total: 2,
      months: [
        {
          month: '2026-08',
          cashNet: '-150.00',
          invested: null,
          earned: null,
          movements: [
            cash({ id: 'tx-a', date: '2026-08-26', label: 'Virement', amount: '-50.00' }),
            cash({ id: 'tx-b', date: '2026-08-04', label: 'Virement', amount: '-100.00' }),
          ],
        },
      ],
    });
    renderTab([account('acc-1')]);
    await settle();

    // The second of the two, which is the row of 4 August: same name, other date, other
    // amount. Getting the wrong one back is exactly the mistake the figures are there for.
    const bins = screen.getAllByLabelText("Supprimer l'opération Virement");
    expect(bins).toHaveLength(2);
    await click(bins[1]!);

    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain(formatDate('2026-08-04'));
    expect(plain(dialog.textContent)).toContain('-100,00 €');
    expect(dialog.textContent).not.toContain(formatDate('2026-08-26'));

    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!);
    expect(del).toHaveBeenCalledWith('/transactions/tx-b');
  });

  it('corrige un ordre sur place, sans envoyer le lecteur sur une autre page', async () => {
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();

    // No link out any more: the row's one control is a button, and it opens here.
    expect(document.querySelector('a')).toBeNull();
    await click(screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/));

    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('MSCI World');
    // Prefilled from the stored decimals, so a correction to one field leaves the four
    // others exactly as they were on file.
    const quantity = dialog.querySelector<HTMLInputElement>('#lot-dialog-quantity')!;
    const unitPrice = dialog.querySelector<HTMLInputElement>('#lot-dialog-unit-price')!;
    expect(quantity.value).toBe('2.5');
    expect(unitPrice.value).toBe('100.00');

    await act(async () => {
      fireEvent.change(quantity, { target: { value: '3,25' } });
    });
    await click(
      [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Enregistrer')!,
    );

    // The comma a French keyboard produces, normalised; every value a decimal string.
    expect(patch).toHaveBeenCalledWith('/positions/line-1/lots/lot-1', {
      date: '2026-08-01',
      side: 'buy',
      quantity: '3.25',
      unitPrice: '100.00',
      fee: null,
    });
  });

  it('refuse une quantite nulle sans rien envoyer, et le dit a cote du formulaire', async () => {
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();
    await click(screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/));

    const dialog = document.querySelector('[role=dialog]')!;
    await act(async () => {
      fireEvent.change(dialog.querySelector('#lot-dialog-quantity')!, { target: { value: '0' } });
    });
    await click(
      [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Enregistrer')!,
    );

    expect(patch).not.toHaveBeenCalled();
    expect(document.querySelector('[role=alert]')!.textContent).toContain('Quantité attendue');
  });

  it('supprime un ordre depuis son formulaire, apres confirmation', async () => {
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();
    await click(screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/));

    const dialog = document.querySelector('[role=dialog]')!;
    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!);
    expect(dialog.textContent).toContain('Supprimer cet ordre définitivement ?');
    // Nothing is sent while the question is on screen.
    expect(del).not.toHaveBeenCalled();

    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Confirmer')!);
    expect(del).toHaveBeenCalledWith('/positions/line-1/lots/lot-1');
  });

  it("dit qu'un ordre sur aucune ligne ne se corrige pas, plutot que d'offrir de le faire", async () => {
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: null,
          invested: '250.00',
          earned: null,
          movements: [lot({ holdingId: null, label: null })],
        },
      ],
    });
    renderTab([account('acc-2')]);
    await settle();

    const row = rows()[0]!;
    expect(row.textContent).toContain('Titre inconnu');
    expect(row.textContent).toContain('Sur aucune ligne');
    expect(row.querySelector('button')).toBeNull();
  });
});

describe('sur un ecran trop etroit pour le tableau', () => {
  it('rend des enregistrements plutot qu un tableau qui deborde', async () => {
    restore?.();
    restore = layOut(PHONE);
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    expect(document.querySelector('table')).toBeNull();
    // One list per month, named by the month it holds, so the bands survive the shape.
    expect(screen.getByRole('list', { name: monthHeading('2026-08') })).toBeTruthy();
    expect(screen.getByRole('list', { name: monthHeading('2026-07') })).toBeTruthy();
  });

  it('garde le montant entier et nomme ce que les colonnes disaient', async () => {
    restore?.();
    restore = layOut(PHONE);
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();

    const record = plain(document.querySelector('li')!.textContent);
    expect(record).toContain('Montant 250,00 €');
    expect(record).toContain('Qté 2,5');
    expect(record).toContain('Prix unit. 100,00 €');
    expect(record).toContain('Depuis +12,3 %');
  });

  it('corrige toujours un ordre sur place', async () => {
    restore?.();
    restore = layOut(PHONE);
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();

    await click(screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/));
    expect(document.querySelector('[role=dialog]')).not.toBeNull();
  });

  it('porte les deux gestes sur la fiche, pas seulement dans le tableau', async () => {
    // The shape a phone actually gets: the record, not the row. A deletion offered on the
    // table alone would be a gesture the reader who has the narrowest screen cannot make.
    restore?.();
    restore = layOut(PHONE);
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();

    const record = document.querySelector('li')!;
    expect(record.querySelector('[aria-label="Modifier l\'opération Cinéma"]')).not.toBeNull();
    const bin = record.querySelector<HTMLButtonElement>(
      '[aria-label="Supprimer l\'opération Cinéma"]',
    )!;
    expect(bin).not.toBeNull();

    await click(bin);
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('Cinéma');
    expect(dialog.textContent).toContain(formatDate('2026-08-26'));
  });

  it('reprend le tableau des qu il tient', async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    expect(document.querySelector('table')).toBeTruthy();
    expect(screen.queryByRole('list', { name: monthHeading('2026-08') })).toBeNull();
  });
});

describe('la liste dit quand elle est bornee', () => {
  it('compte ce qui manque et va le chercher', async () => {
    movementsAre({ ...BOTH, total: 412 });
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
    movementsAre({ total: 0, months: [] });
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
