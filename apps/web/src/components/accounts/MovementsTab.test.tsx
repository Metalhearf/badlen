import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, patch, del, ApiError } = await import('../../test/doubles/api');

const { MovementsTab } = await import('./MovementsTab');
type AccountRow = import('../../lib/accounts').AccountRow;
const { monthHeading } = await import('../../lib/movements');
const { formatDate } = await import('../../lib/preferences');
const i18n = (await import('../../i18n')).default;

/**
 * The Mouvements tab of a category and of an account.
 *
 * What is under test is the decisions this tab makes, each of which shows on screen and
 * could have been made the other way: both natures of movement are drawn and each says
 * what it is; the columns are the ones the perimeter has something to put in; the
 * percentage is on a purchase and on nothing else; both natures are corrected here rather
 * than on another page; and the one link out is the ledger narrowed to this account, drawn
 * on a compte alone.
 *
 * The month figures are asserted as coming from the answer rather than as computed here:
 * an amount summed in the browser is a cent waiting to be lost.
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
      onDeletedLines: null,
      earned: null,
      movements: [cash(), lot()],
    },
    {
      month: '2026-07',
      cashNet: '2600.00',
      invested: null,
      onDeletedLines: null,
      earned: null,
      movements: [cash({ id: 'tx-2', date: '2026-07-02', label: 'Salaire', amount: '2600.00' })],
    },
  ],
};

/** A perimeter of orders alone, which is what a PEA brings back. */
const ORDERS_ONLY = {
  total: 1,
  months: [
    {
      month: '2026-08',
      cashNet: null,
      invested: '250.00',
      onDeletedLines: null,
      earned: null,
      movements: [lot()],
    },
  ],
};

/** A perimeter of cash flows alone, which is what a current account brings back. */
const CASH_ONLY = {
  total: 1,
  months: [
    {
      month: '2026-08',
      cashNet: '-28.00',
      invested: null,
      onDeletedLines: null,
      earned: null,
      movements: [cash()],
    },
  ],
};

/** A step between two typed balances, as the server hands it over. */
function step(over: Record<string, unknown> = {}) {
  return {
    kind: 'balance',
    // The closing balance's id, which is the row the qualification is written on.
    id: 'bal-2',
    date: '2026-08-31',
    fromDate: '2026-07-31',
    from: '7500.00',
    to: '8000.00',
    amount: '500.00',
    accountId: 'acc-3',
    accountName: 'Livret A',
    changeKind: null,
    // A livret holds no operation: nothing explains the step, and it is asked about.
    explained: null,
    qualifiable: true,
    ...over,
  };
}

/** A livret: no operation of its own, and its history read as the steps between balances. */
const STEPS_ONLY = {
  total: 1,
  months: [
    {
      month: '2026-08',
      cashNet: null,
      invested: null,
      onDeletedLines: null,
      earned: null,
      movements: [step()],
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

function renderTab(accounts: AccountRow[], entry = '/courant/mouvements') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/:category/:tab" element={<MovementsTab accounts={accounts} />} />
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

/**
 * The words offered beside one movement, and not the filters above the table.
 *
 * The search bar over the record carries pressable chips of its own: Entrées, Sorties,
 * and the rest, so a sweep of the whole document answers with those first. Scoped to
 * the rows, which is where the question about a movement is asked.
 */
function pressable(): HTMLButtonElement[] {
  return [...document.querySelectorAll('tbody button[aria-pressed]')] as HTMLButtonElement[];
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

describe('the movements arrive separated into months', () => {
  it("names every month in the reader's language, newest first", async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    const months = [...document.querySelectorAll('h2')].map((h) => h.textContent);
    expect(months).toEqual(['Août 2026', 'Juillet 2026']);
  });

  it('asks for the whole perimeter in one request, whatever its order', async () => {
    renderTab([account('acc-2'), account('acc-1')]);
    await settle();

    const asked = get.mock.calls.map(([p]) => p).filter((p: string) => p.startsWith('/movements'));
    // One request for the whole set, and the ids sorted, so the order of the list above
    // this tab cannot mint a second cache entry for the same question.
    expect(asked).toEqual(['/movements?accounts=acc-1%2Cacc-2&limit=60']);
  });

  it("shows the month's figures exactly as the answer gives them", async () => {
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

  it('names the month as the header of the group of rows it opens', async () => {
    renderTab([account('acc-1')]);
    await settle();

    const band = document.querySelector('tbody th')!;
    expect(band.getAttribute('scope')).toBe('rowgroup');
    expect(band.textContent).toContain('Août 2026');
  });
});

describe('the columns are the ones the perimeter can fill', () => {
  it('draws neither a quantity nor a unit price on a cash account', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();

    expect(headers()).toEqual(['Date', 'Libellé', 'Catégorie', 'Montant', 'Actions']);
  });

  it('files the category of an operation in a column, as the ledger of operations does', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();

    // Under the label it read as part of the shop's name and made every row two lines
    // tall. The bar above this list filters on it, and a value rows are picked by is a
    // value rows are compared by.
    const cells = [...rows()[0]!.querySelectorAll('td')].map((td) => td.textContent);
    expect(cells[1]).toBe('Cinéma');
    expect(cells[2]).toBe('Sorties culturelles');
  });

  it('draws no category column where nothing is filed under one', async () => {
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: '-28.00',
          invested: null,
          onDeletedLines: null,
          earned: null,
          movements: [cash({ categoryId: null, categoryName: null })],
        },
      ],
    });
    renderTab([account('acc-1')]);
    await settle();

    expect(headers()).not.toContain('Catégorie');
  });

  it('draws the quantity, the unit price and what the purchase has done since, on a securities account', async () => {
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

  it('carries every column on a mixed category, leaving empty what a cash flow does not say', async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    expect(headers()).toEqual([
      'Date',
      'Libellé',
      'Catégorie',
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
    expect(cells[4]).toBe('');
    expect(cells[5]).toBe('');
    expect(cells[7]).toBe('');
  });

  it('asks its question in a column of its own, and draws no gestures on a livret', async () => {
    movementsAre(STEPS_ONLY);
    renderTab([account('acc-3')]);
    await settle();

    // The two words the reader answers with are not gestures on a row, and they no longer
    // share the column of the pencils: the header over them is a question, which is what
    // says those words are pressed rather than read. And a livret stores none of its rows,
    // so there is nothing to correct and no column promising there is.
    expect(headers()).toEqual(['Date', 'Libellé', 'Montant', "De quoi s'agit-il ?"]);
    const cells = [...rows()[0]!.querySelectorAll('td')];
    expect([...cells[3]!.querySelectorAll('button[aria-pressed]')]).toHaveLength(2);
  });

  it('names the account only where the perimeter carries several', async () => {
    const { unmount } = renderTab([account('acc-1'), account('acc-2')]);
    await settle();
    expect(headers()).toContain('Compte');

    unmount();
    renderTab([account('acc-1')]);
    await settle();
    expect(headers()).not.toContain('Compte');
  });
});

describe('every nature of movement says what it is', () => {
  it('has a cash flow carry its label, its date, its category and its signed amount', async () => {
    renderTab([account('acc-1')]);
    await settle();

    const row = rows()[0]!;
    expect(row.textContent).toContain('Cinéma');
    expect(row.textContent).toContain('Sorties culturelles');
    expect(plain(row.textContent)).toContain('-28,00');
    // Coloured by its own sign, which an order never is.
    expect(row.querySelector('.text-negative')).not.toBeNull();
  });

  it('has an order carry its side, its quantity, its unit price and its gross amount', async () => {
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

describe("the performance is a purchase's and nothing else's", () => {
  it('carries the percentage on the purchase and nothing on the cash flow beside it', async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    const [flow, order] = rows();
    expect(plain(order!.textContent)).toContain('+12,3 %');
    // No dash, no placeholder: the row that cannot answer leaves the cell empty.
    expect(flow!.textContent).not.toContain('%');
  });

  it('carries nothing on a sale, and then draws no column at all', async () => {
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: null,
          invested: '-220.00',
          onDeletedLines: null,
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

  it('explains the percentage once, and only where there is an order', async () => {
    const { unmount } = renderTab([account('acc-2')]);
    await settle();
    expect(screen.getAllByLabelText(/dernier cours connu/)).toHaveLength(1);

    // A perimeter of cash flows alone never draws the sentence: there is nothing to explain.
    unmount();
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();
    expect(screen.queryByLabelText(/dernier cours connu/)).toBeNull();
  });
});

describe('both natures are corrected here, and neither sends the reader elsewhere', () => {
  it("opens the operation's form on the operation that was clicked", async () => {
    renderTab([account('acc-1')]);
    await settle();

    await click(screen.getByLabelText("Modifier l'opération Cinéma"));

    // The dialog the operations page already uses, prefilled from the row: the label is
    // what proves it opened on this operation rather than on a blank form.
    const dialog = document.querySelector('dialog[open]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.querySelector<HTMLInputElement>('input[value="Cinéma"]')).not.toBeNull();
  });

  it('asks for confirmation before deleting an operation, naming it', async () => {
    renderTab([account('acc-1')]);
    await settle();

    await click(screen.getByLabelText("Supprimer l'opération Cinéma"));

    const dialog = document.querySelector('dialog[open]')!;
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

  it('tells two operations of one name apart by their date and their amount', async () => {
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
          onDeletedLines: null,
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

    const dialog = document.querySelector('dialog[open]')!;
    expect(dialog.textContent).toContain(formatDate('2026-08-04'));
    expect(plain(dialog.textContent)).toContain('-100,00 €');
    expect(dialog.textContent).not.toContain(formatDate('2026-08-26'));

    await click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!);
    expect(del).toHaveBeenCalledWith('/transactions/tx-b');
  });

  it('corrects an order in place, without sending the reader to another page', async () => {
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();

    // The row's own control is a button and it opens here, not a link to another page.
    // The one link this tab draws is the way out above the list, asserted on its own below.
    const correct = screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/);
    expect(correct.tagName).toBe('BUTTON');
    await click(correct);

    const dialog = document.querySelector('dialog[open]')!;
    expect(dialog.textContent).toContain('MSCI World');
    // Prefilled from the stored decimals, so a correction to one field leaves the four
    // others exactly as they were on file.
    const quantity = dialog.querySelector<HTMLInputElement>('#lot-dialog-quantity')!;
    const unitPrice = dialog.querySelector<HTMLInputElement>('#lot-dialog-unit-price')!;
    expect(quantity.value).toBe('2,5');
    expect(unitPrice.value).toBe('100,00');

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

  it('refuses a quantity of zero without sending anything, and says so by the form', async () => {
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();
    await click(screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/));

    const dialog = document.querySelector('dialog[open]')!;
    await act(async () => {
      fireEvent.change(dialog.querySelector('#lot-dialog-quantity')!, { target: { value: '0' } });
    });
    await click(
      [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Enregistrer')!,
    );

    expect(patch).not.toHaveBeenCalled();
    expect(document.querySelector('[role=alert]')!.textContent).toContain('Saisissez une quantité');
  });

  it('deletes an order from its own form, after confirmation', async () => {
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();
    await click(screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/));

    const dialog = document.querySelector('dialog[open]')!;
    const deleteButton = () =>
      [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!;
    await click(deleteButton());
    // The date and the amount, because a line carries several orders of the same name and
    // the heading above names only the security.
    expect(plain(dialog.textContent)).toContain("Supprimer l'ordre du 01 août 2026, 250,00 € ?");
    // Nothing is sent while the question is on screen.
    expect(del).not.toHaveBeenCalled();

    await click(deleteButton());
    expect(del).toHaveBeenCalledWith('/positions/line-1/lots/lot-1');
  });

  it('says the line of an orphan order was deleted, and deletes it after confirmation', async () => {
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: null,
          invested: '250.00',
          onDeletedLines: '250.00',
          earned: null,
          movements: [lot({ holdingId: null })],
        },
      ],
    });
    renderTab([account('acc-2')]);
    await settle();

    expect(plain(document.querySelector('tbody')!.textContent)).toContain(
      'Sur ligne supprimée 250,00 €',
    );
    const row = rows()[0]!;
    expect(row.textContent).toContain('Ligne supprimée, ordre conservé');
    // The bin alone: there is no line to open a form on.
    expect(row.querySelectorAll('button')).toHaveLength(1);

    await click(screen.getByLabelText(/Supprimer l'ordre du .* sur MSCI World/));
    const dialog = document.querySelector('dialog[open]')!;
    expect(plain(dialog.textContent)).toContain('Achat · 01 août 2026 · 2,5 × 100,00 € · 250,00 €');
    expect(del).not.toHaveBeenCalled();

    await click(
      [...dialog.querySelectorAll('button')].find((b) => b.textContent === "Supprimer l'ordre")!,
    );
    expect(del).toHaveBeenCalledWith('/accounts/acc-2/lots/lot-1');
  });
});

/**
 * The one link this tab draws, and the perimeter it is drawn on.
 *
 * It is the other reading of the same movements: the ledger of operations, narrowed to this
 * account. Asserted on its address rather than on its presence alone, and through the
 * parameter the ledger actually reads its filters with, a link landing on an unfiltered
 * list would look identical from here and answer a different question.
 */
describe('the way out to the ledger of operations', () => {
  beforeEach(() => {
    movementsAre(ORDERS_ONLY);
  });

  it('leads from an account to the ledger filtered on that account', async () => {
    renderTab([account('acc-2')]);
    await settle();

    const out = screen.getByRole('link', { name: 'Toutes les opérations de ce compte' });
    expect(out.getAttribute('href')).toBe('/operations?compte=acc-2');
  });

  /* A category is several accounts and that list filters on one, so there is no address to
     send the reader to: no link at all rather than one promising this category and landing
     on every operation the reader owns. */
  it('does not draw it on a category', async () => {
    renderTab([account('acc-2'), account('acc-3')]);
    await settle();

    expect(screen.queryByRole('link', { name: /opérations/ })).toBeNull();
  });
});

describe('on a screen too narrow for the table', () => {
  it('renders records rather than a table that overflows', async () => {
    restore?.();
    restore = layOut(PHONE);
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    expect(document.querySelector('table')).toBeNull();
    // One list per month, named by the month it holds, so the bands survive the shape.
    expect(screen.getByRole('list', { name: monthHeading('2026-08') })).toBeTruthy();
    expect(screen.getByRole('list', { name: monthHeading('2026-07') })).toBeTruthy();
  });

  it('keeps the amount whole and names what the columns said', async () => {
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

  it('still corrects an order in place', async () => {
    restore?.();
    restore = layOut(PHONE);
    movementsAre(ORDERS_ONLY);
    renderTab([account('acc-2')]);
    await settle();

    await click(screen.getByLabelText(/Corriger l'ordre du .* sur MSCI World/));
    expect(document.querySelector('dialog[open]')).not.toBeNull();
  });

  it('carries both gestures on the record, and not only in the table', async () => {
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
    const dialog = document.querySelector('dialog[open]')!;
    expect(dialog.textContent).toContain('Cinéma');
    expect(dialog.textContent).toContain(formatDate('2026-08-26'));
  });

  it('takes the table back as soon as it fits', async () => {
    renderTab([account('acc-1'), account('acc-2')]);
    await settle();

    expect(document.querySelector('table')).toBeTruthy();
    expect(screen.queryByRole('list', { name: monthHeading('2026-08') })).toBeNull();
  });
});

describe('the list says when it is capped', () => {
  it('counts what is missing and goes and fetches it', async () => {
    movementsAre({ ...BOTH, total: 412 });
    renderTab([account('acc-1')]);
    await settle();

    expect(screen.getByText(/3 mouvements sur 412/)).not.toBeNull();

    await click(screen.getByText('Afficher plus de mois'));
    const asked = get.mock.calls.map(([p]) => p).filter((p: string) => p.startsWith('/movements'));
    expect(asked[asked.length - 1]).toBe('/movements?accounts=acc-1&limit=120');
  });

  it('offers nothing when everything is in', async () => {
    renderTab([account('acc-1')]);
    await settle();

    expect(screen.queryByText('Afficher plus de mois')).toBeNull();
  });

  it('has a perimeter with no movement say so rather than staying blank', async () => {
    movementsAre({ total: 0, months: [] });
    renderTab([account('acc-1')]);
    await settle();

    expect(screen.getByText(/Aucun mouvement ici/)).not.toBeNull();
  });
});

/**
 * The step between two stated balances, and what the reader says about it.
 *
 * The four things that make this row worth existing, each of which could have been done
 * the other way and would have been wrong:
 *
 *  - it is drawn as a movement, dated, signed, in the calendar of the others;
 *  - it says "variation" until somebody says otherwise, and never guesses interest;
 *  - the two words that answer it are visible, pressed when true, and take the answer
 *    back when pressed again;
 *  - the answer travels to the balance it ends on, through the route that repairs one.
 */
describe('a step between two stated balances', () => {
  it('carries its date, its signed amount, and the two figures it is the difference of', async () => {
    movementsAre(STEPS_ONLY);
    renderTab([account('acc-3')]);
    await settle();

    const cells = [...rows()[0]!.querySelectorAll('td')].map((td) => plain(td.textContent));
    expect(cells[0]).toBe(formatDate('2026-08-31'));
    // The name is a sentence in the reader's language, and the subtraction is shown
    // rather than asserted: five hundred euros from what to what.
    expect(cells[1]).toContain('Variation du solde');
    expect(cells[1]).toContain('7 500,00 €');
    expect(cells[1]).toContain('8 000,00 €');
    expect(cells[1]).toContain(formatDate('2026-07-31'));
    // Signed the way every other amount of this app is: the figure carries the colour of
    // its sign rather than a plus this application prints nowhere else.
    expect(cells[2]).toBe('500,00 €');
    expect(rows()[0]!.querySelectorAll('td')[2]!.className).toContain('positive');
  });

  it('says nothing about what it does not know, while nobody has said it', async () => {
    movementsAre(STEPS_ONLY);
    renderTab([account('acc-3')]);
    await settle();

    // Neither of the two answers is taken, and the row is named after that state.
    const said = pressable();
    expect(said.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(plain(document.body.textContent)).toContain('Variation du solde');
  });

  it('writes what the reader says onto the balance that closes the step', async () => {
    movementsAre(STEPS_ONLY);
    patch.mockResolvedValue({ ok: true });
    renderTab([account('acc-3')]);
    await settle();

    await click(screen.getByRole('button', { name: /Intérêts/ }));

    expect(patch).toHaveBeenCalledWith('/accounts/acc-3/balance/bal-2', {
      changeKind: 'earnings',
    });
  });

  it('names the row by what the reader said, and presses the word that is true', async () => {
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: null,
          invested: null,
          onDeletedLines: null,
          earned: '500.00',
          movements: [step({ changeKind: 'earnings' })],
        },
      ],
    });
    renderTab([account('acc-3')]);
    await settle();

    const cells = [...rows()[0]!.querySelectorAll('td')].map((td) => plain(td.textContent));
    expect(cells[1]).toContain('Intérêts');
    expect(cells[1]).not.toContain('Variation du solde');
    const pressed = [...rows()[0]!.querySelectorAll('button[aria-pressed="true"]')];
    expect(pressed.map((b) => b.textContent)).toEqual(['Intérêts']);
  });

  it('takes back an answer given by mistake, by pressing the chosen word again', async () => {
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: null,
          invested: null,
          onDeletedLines: null,
          earned: null,
          movements: [step({ changeKind: 'transfer' })],
        },
      ],
    });
    patch.mockResolvedValue({ ok: true });
    renderTab([account('acc-3')]);
    await settle();

    // Found by the name it would have had unpressed: the state of this control lives in
    // `aria-pressed`, and a name that changed with it made a walk lose the button it had
    // just clicked. Which is what happened, in a real browser, before it was fixed.
    await click(screen.getByRole('button', { name: /était\u202f: Versement$/, pressed: true }));

    expect(patch).toHaveBeenCalledWith('/accounts/acc-3/balance/bal-2', { changeKind: null });
  });

  it('offers the words that can be true of the amount beside it', async () => {
    // A balance that fell: what the account produced is fees, and what the reader moved
    // is a withdrawal. Neither "interest" nor "deposit" could be true of -500 euros.
    movementsAre({
      total: 1,
      months: [
        {
          month: '2026-08',
          cashNet: null,
          invested: null,
          onDeletedLines: null,
          earned: null,
          movements: [step({ amount: '-500.00', from: '8000.00', to: '7500.00' })],
        },
      ],
    });
    renderTab([account('acc-3')]);
    await settle();

    const words = pressable().map((b) => b.textContent);
    expect(words).toEqual(['Frais', 'Retrait']);
  });

  /**
   * The defect this column exists against, in the reader's words: "Frais et Retrait je ne
   * sais pas ce que c'est". Four nouns in rounded pills, in the column headed ACTIONS,
   * two rows under a purchase whose ACHAT badge is a rounded pill that does nothing: they
   * read as a label on the row rather than as the two answers they are. The header asks
   * the question they answer, so a reader meets it before the words.
   */
  it('writes the question once, over the column the answers live in', async () => {
    movementsAre(STEPS_ONLY);
    renderTab([account('acc-3')]);
    await settle();

    const asked = [...document.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(asked).toContain("De quoi s'agit-il ?");
    // And not on every row: sixty steps would print it sixty times.
    expect(document.querySelectorAll('tbody')[0]!.textContent).not.toContain("De quoi s'agit-il ?");
  });

  it('writes it on each record instead, where there is no header to carry it', async () => {
    restore?.();
    restore = layOut(PHONE);
    movementsAre(STEPS_ONLY);
    renderTab([account('acc-3')]);
    await settle();

    expect(document.querySelector('table')).toBeNull();
    expect(document.querySelector('li')!.textContent).toContain("De quoi s'agit-il ?");
  });

  it('says what a step is, once, and only where there is one', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();
    expect(plain(document.body.textContent)).not.toContain("Une variation de solde n'est pas");

    cleanup();
    movementsAre(STEPS_ONLY);
    renderTab([account('acc-3')]);
    await settle();
    expect(plain(document.body.textContent)).toContain(
      "Une variation de solde n'est pas une opération",
    );
  });

  it("counts the month's interest apart, mixing it into neither the net nor the invested", async () => {
    movementsAre({
      total: 2,
      months: [
        {
          month: '2026-08',
          cashNet: '-28.00',
          invested: null,
          onDeletedLines: null,
          earned: '500.00',
          movements: [step({ changeKind: 'earnings' }), cash()],
        },
      ],
    });
    renderTab([account('acc-1'), account('acc-3')]);
    await settle();

    // The band carries the two figures apart, each named, and neither is a sum of both.
    const band = plain(document.querySelector('h2')!.parentElement!.textContent);
    expect(band).toContain('Net -28,00 €');
    expect(band).toContain('Intérêts 500,00 €');
  });

  it('carries both words on the record too, where the table does not fit', async () => {
    restore?.();
    restore = layOut(PHONE);
    movementsAre(STEPS_ONLY);
    renderTab([account('acc-3')]);
    await settle();

    expect(document.querySelector('table')).toBe(null);
    // The two words of the row itself, and not the two of the filter bar above the list
    // (Entrées / Sorties), which is pressed the same way and is not what this holds.
    const record = screen.getByText('Intérêts').closest('li, article, div[class*="rounded"]')!;
    const words = [...record.querySelectorAll('button[aria-pressed]')].map((b) => b.textContent);
    expect(words).toEqual(['Intérêts', 'Versement']);
  });

  it('says so when the server refuses, rather than letting it read as saved', async () => {
    movementsAre(STEPS_ONLY);
    patch.mockRejectedValue(new Error('403'));
    renderTab([account('acc-3')]);
    await settle();

    await click(screen.getByRole('button', { name: /Intérêts/ }));

    // The shared sentence for a write that never reached the server: the rejection is
    // not an ApiError, so there is no sentence of its own to show.
    expect(plain(screen.getByRole('alert').textContent)).toContain(
      plain(i18n.t('common:actionError')),
    );
  });
});

/**
 * Where a row's two gestures are drawn, which is the second thing the reader saw.
 *
 * jsdom lays nothing out, so this is asserted on the box and not on its abscissa: the
 * pair was a `flex` span, which is a block as wide as its cell, and its two icons
 * therefore sat at the left of a cell whose header is at the right, beside a column of
 * qualification buttons that were correctly at the right, in the same column.
 */
describe('the gestures of a row sit where their header is', () => {
  it('keeps the pair inline, so the cell can put it to the right', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();

    const cell = [...rows()[0]!.querySelectorAll('td')].at(-1)!;
    expect(cell.className).toContain('text-right');
    const pair = cell.querySelector('span')!;
    expect(pair.className).toContain('inline-flex');
    expect(pair.className).not.toMatch(/(^|\s)flex(\s|$)/);
  });
});

describe('the month as a heading', () => {
  it('starts on a capital, being a heading and not a fragment of a sentence', () => {
    expect(monthHeading('2026-05')).toBe('Mai 2026');
    expect(monthHeading('2026-01')).toBe('Janvier 2026');
  });
});

/**
 * Deleting one cash flow, from this tab.
 *
 * The gesture is shared with the ledger of operations (`useOperationDeletion`), and both
 * callers are held to it: the reader is promised the row gone on the screen they are on,
 * and a hook proved on the other screen proves nothing about this one.
 */
describe('deleting a cash flow from this tab', () => {
  const dialog = () => document.querySelector('dialog[open]');
  const confirm = () =>
    [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Supprimer')!;

  it('takes the movement off the calendar and reads the perimeter again', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();
    expect(rows()).toHaveLength(1);

    await click(screen.getByLabelText("Supprimer l'opération Cinéma"));
    // Nothing is sent while the question is on screen.
    expect(del).not.toHaveBeenCalled();

    del.mockImplementation(async () => {
      movementsAre({ total: 0, months: [] });
      return undefined;
    });
    const before = get.mock.calls.filter(([p]) => (p as string).startsWith('/movements')).length;
    await click(confirm());

    expect(del).toHaveBeenCalledWith('/transactions/tx-1');
    expect(rows()).toHaveLength(0);
    expect(screen.getByText(/Aucun mouvement ici/)).not.toBeNull();
    // The question closes on its own rather than sitting over the tab it just changed.
    expect(dialog()).toBeNull();
    // Read again from the route, rather than spliced out of the array in hand: the month
    // totals and the capped count come from the answer and cannot be edited here.
    expect(
      get.mock.calls.filter(([p]) => (p as string).startsWith('/movements')).length,
    ).toBeGreaterThan(before);
  });

  it('keeps the question open and says on it what the route refused', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();

    await click(screen.getByLabelText("Supprimer l'opération Cinéma"));
    del.mockRejectedValue(new ApiError(409, 'Cette opération est verrouillée.'));
    await click(confirm());

    // On the dialog, where the reader is looking, and not on the tab behind it.
    expect(dialog()!.querySelector('[role=alert]')?.textContent).toBe(
      'Cette opération est verrouillée.',
    );
    expect(rows()).toHaveLength(1);
  });
});

/**
 * The tab asks the server, with the ledger's filters, and keeps them in the address, so a
 * search reaches rows beyond the first page.
 */
describe('the search and the filters are the server’s and live in the address', () => {
  const movementCalls = () =>
    get.mock.calls.map((c) => String(c[0])).filter((p) => p.startsWith('/movements'));

  it('sends what the address holds, and says how it is cut', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')], '/courant/mouvements?recherche=cine&sens=sorties&du=2026-08-01');
    await settle();

    const [asked] = movementCalls();
    const query = new URLSearchParams(asked!.split('?')[1]);
    expect(query.get('accounts')).toBe('acc-1');
    expect(query.get('q')).toBe('cine');
    expect(query.get('direction')).toBe('out');
    expect(query.get('from')).toBe('2026-08-01');
  });

  it('asks again, from the server, when a chip is pressed', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')]);
    await settle();
    expect(movementCalls()).toHaveLength(1);

    await click(screen.getByRole('button', { name: /sorties/i }));

    const last = new URLSearchParams(movementCalls().at(-1)!.split('?')[1]);
    expect(last.get('direction')).toBe('out');
  });

  it('says the movements are still there when the search finds none, and offers the way out', async () => {
    movementsAre({ total: 0, months: [] });
    renderTab([account('acc-1')], '/courant/mouvements?recherche=zzz');
    await settle();

    expect(screen.getByText('Aucun mouvement ne correspond')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Aucune opération pour');
    expect(screen.getByRole('button', { name: /effacer les filtres/i })).toBeTruthy();
  });

  it('does not ask the server for a period that ends before it starts', async () => {
    movementsAre(CASH_ONLY);
    renderTab([account('acc-1')], '/courant/mouvements?du=2026-08-10&au=2026-08-01');
    await settle();

    expect(movementCalls()).toHaveLength(0);
    expect(screen.getByRole('button', { name: /période/i })).toBeTruthy();
  });
});

describe('a step the account operations explain', () => {
  it('shows what the operations took, and asks nothing about the remainder', async () => {
    movementsAre({
      total: 2,
      months: [
        {
          month: '2026-08',
          cashNet: '-28.00',
          invested: null,
          onDeletedLines: null,
          earned: null,
          movements: [
            step({
              amount: '25.00',
              from: '1000.00',
              to: '1130.00',
              explained: '105.00',
              qualifiable: false,
              accountId: 'acc-1',
            }),
            cash(),
          ],
        },
      ],
    });
    renderTab([account('acc-1')]);
    await settle();

    expect(pressable()).toHaveLength(0);
    expect(document.body.textContent).toContain('Hors 105,00');
    // Said once above the list, not on each step.
    expect(document.body.textContent).not.toContain('seul le reste');
    expect(headers()).not.toContain("De quoi s'agit-il ?");
  });

  it('keeps the two words on an account whose return is read from its balance steps', async () => {
    movementsAre({
      total: 2,
      months: [
        {
          month: '2026-08',
          cashNet: '-28.00',
          invested: null,
          onDeletedLines: null,
          earned: null,
          movements: [
            step({
              amount: '25.00',
              from: '1000.00',
              to: '1130.00',
              explained: '105.00',
              qualifiable: true,
              accountId: 'acc-1',
            }),
            cash(),
          ],
        },
      ],
    });
    renderTab([account('acc-1')]);
    await settle();

    expect(pressable().length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain('Hors 105,00');
  });
});
