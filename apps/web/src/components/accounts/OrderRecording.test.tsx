import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, post } = await import('../../test/doubles/api');

const { MovementsTab } = await import('./MovementsTab');
type AccountRow = import('../../lib/accounts').AccountRow;
type PositionRow = import('../../lib/positions').PositionRow;
const i18n = (await import('../../i18n')).default;

/**
 * Recording a dated order from the account's Mouvements tab.
 *
 * This file holds that door, and the four things that decide it is worth the one it
 * replaces:
 *
 *  - the line is picked, since this screen does not know it;
 *  - what the line carries is on screen before and after the write, or an order is
 *    recorded blind, which is the one thing the move could have lost;
 *  - the switch of the first lot is announced where it is about to happen;
 *  - an account with no line says so and leads where one is created, rather than opening
 *    an empty list.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** The two fields of an account this tab reads, plus the name it shows. */
function account(over: Partial<AccountRow> = {}): AccountRow {
  return {
    id: 'acc-1',
    name: 'PEA Parquet Direct',
    type: 'pea',
    archived: false,
    ...over,
  } as AccountRow;
}

/** A line of the account, as GET /positions answers it. */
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
    quantity: '100',
    quantityFromLots: false,
    costBasis: '15000.00',
    costBasisUnit: '150.00',
    price: '200',
    value: '20000.00',
    priceDate: '2026-08-14',
    worthlessAt: null,
    quoteCurrency: null,
    weight: 100,
    gainAbs: '5000.00',
    gainPct: 33.33,
    feesTotal: null,
    feesFromLots: false,
    spark: ['19000.00', '20000.00'],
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

/** A month of orders, which is what a securities account brings back. */
const MONTHS = {
  total: 1,
  months: [
    {
      month: '2026-08',
      cashNet: null,
      invested: '250.00',
      onDeletedLines: null,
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
 * The server state for one render: the movements of the perimeter, and the lines
 * /positions answers. `lines` is a function, because the second read is not the first: it
 * is the one that carries the consequence of the write.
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

/** What a reader does: open the recording door of the tab. */
async function openDialog(accounts: AccountRow[] = [account()]) {
  renderTab(accounts);
  await settle();
  await click('Enregistrer un ordre');
  return screen.getByRole('dialog');
}

/** One of the five fields of the order, by its id and not by its label. */
function orderField(id: string): HTMLInputElement {
  const found = document.getElementById(`lot-add-${id}`);
  expect(found).toBeTruthy();
  return found as HTMLInputElement;
}

/** The five values of an order dated 12 March 2026, typed the way a reader types them. */
function fillOrder() {
  fireEvent.change(orderField('date'), { target: { value: '12/03/2026' } });
  fireEvent.change(orderField('quantity'), { target: { value: '12' } });
  fireEvent.change(orderField('unit-price'), { target: { value: '190' } });
}

describe('the door that records an order lives on the movements tab', () => {
  it('is offered on an account that carries lines', async () => {
    serve({ lines: () => [line()] });
    renderTab([account()]);
    await settle();

    expect(screen.getByRole('button', { name: 'Enregistrer un ordre' })).toBeTruthy();
  });

  it('is not offered on a passbook, which carries no order', async () => {
    serve({ lines: () => [] });
    renderTab([account({ type: 'savings' })]);
    await settle();

    expect(screen.queryByRole('button', { name: 'Enregistrer un ordre' })).toBeNull();
    // And /positions is not asked for at all: that would be a book fetched for nothing.
    expect(get.mock.calls.flat()).not.toContain('/positions');
  });

  it('shares its row with the way out to the ledger of operations', async () => {
    // The two controls of this tab's header, and they do not fight for the room: the way
    // out on the left, the recording on the right. Both exist on an account, and this
    // assertion is what holds them on one row.
    serve({ lines: () => [line()] });
    renderTab([account()]);
    await settle();

    const row = screen.getByRole('button', { name: 'Enregistrer un ordre' }).parentElement!;
    expect(row.querySelector('a')?.textContent).toContain('Toutes les opérations');
  });

  it('is offered while the account has no movement yet', async () => {
    // The case that matters most: a line typed by hand, no order, so the tab is empty.
    // That is where the first order waits, and a door written inside the list would be
    // missing from exactly that screen.
    serve({ lines: () => [line()], months: { total: 0, months: [] } });
    renderTab([account()]);
    await settle();

    expect(screen.getByRole('button', { name: 'Enregistrer un ordre' })).toBeTruthy();
  });
});

describe('recording an order from that tab', () => {
  it("writes to the chosen line's lots route, values exactly as typed", async () => {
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

  it('picks the line among the ones the account holds, and writes to that one', async () => {
    serve({
      lines: () => [line(), line({ id: 'h2', name: 'Mappemonde Tech', ticker: 'MPTQ' })],
    });
    post.mockResolvedValue({});
    const dialog = await openDialog();

    await act(async () => {
      within(dialog)
        .getByRole('button', { name: /, Ligne$/ })
        .click();
    });
    await act(async () => {
      screen.getByRole('option', { name: 'Mappemonde Tech' }).click();
    });
    fillOrder();
    await click("Enregistrer l'ordre");

    expect(post.mock.calls[0]![0]).toBe('/positions/h2/lots');
  });

  it('names the account in the list when the perimeter carries several', async () => {
    // Over a category, two lines of one fund are told apart by their account alone.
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

    await act(async () => {
      within(dialog)
        .getByRole('button', { name: /, Ligne$/ })
        .click();
    });
    expect(within(dialog).getAllByRole('option')[0]!.textContent).toContain('PEA Parquet Direct');
  });

  // It used to land on the first line of the list, which nobody had picked.
  it('refuses an order whose line was never picked among several, under the picker', async () => {
    serve({
      lines: () => [line(), line({ id: 'h2', name: 'Mappemonde Tech', ticker: 'MPTQ' })],
    });
    const dialog = await openDialog();

    fillOrder();
    await click("Enregistrer l'ordre");

    expect(post).not.toHaveBeenCalled();
    const picker = within(dialog).getByRole('button', { name: /, Ligne$/ });
    expect(picker.textContent).toContain('Choisir');
    expect(picker.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(picker.getAttribute('aria-describedby')!)!.textContent).toBe(
      'Ligne : faites un choix dans la liste.',
    );
    expect(document.activeElement).toBe(picker);
  });

  it('refuses an incomplete date without sending anything, where the reader is looking', async () => {
    serve({ lines: () => [line()] });
    await openDialog();

    fireEvent.change(orderField('date'), { target: { value: '12/03' } });
    fireEvent.change(orderField('quantity'), { target: { value: '12' } });
    fireEvent.change(orderField('unit-price'), { target: { value: '190' } });
    await click("Enregistrer l'ordre");

    expect(post).not.toHaveBeenCalled();
    // The refusal prescribes no notation: the box takes every one of them.
    expect(screen.getByRole('alert').textContent).toMatch(/n'a pas été comprise/);
  });
});

/**
 * What the reader reads back. A dialog standing apart from the lots has to say the three
 * figures itself, where a panel sitting above them got them for free.
 */
describe('what the line carries is on screen, before and after', () => {
  it('shows the quantity, the invested amount and the fees of the chosen line', async () => {
    serve({ lines: () => [line({ feesTotal: '24.00' })] });
    const dialog = await openDialog();
    const said = dialog.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain('Ce que détient cette ligne');
    expect(said).toContain('100');
    expect(said).toContain('15 000,00 €');
    expect(said).toContain('24,00 €');
  });

  it("reads the line's quantity again after the write", async () => {
    // The answer of /positions changes the moment the order is sent, the way the server
    // will: 100 units typed by hand, then 12 decided by the dated order alone.
    let recorded = false;
    serve({
      lines: () => (recorded ? [line({ quantity: '12', quantityFromLots: true })] : [line()]),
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
    expect(said).not.toMatch(/Ce que détient cette ligne (.*)100/);
  });

  it('says what the line now holds, once the refreshed answer has it', async () => {
    let recorded = false;
    serve({
      lines: () => (recorded ? [line({ quantity: '625.052', quantityFromLots: true })] : [line()]),
    });
    post.mockImplementation(() => {
      recorded = true;
      return Promise.resolve({});
    });
    await openDialog();

    fillOrder();
    await click("Enregistrer l'ordre");

    expect(screen.getByRole('status').textContent).toBe(
      'Ordre enregistré\u202f: la ligne compte désormais 625,052 parts.',
    );
  });
});

describe('the switch of the first lot is announced here too', () => {
  it("warns for as long as the line's quantity is the typed one", async () => {
    serve({ lines: () => [line()] });
    const dialog = await openDialog();
    const said = dialog.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain("comme lot d'ouverture");
    // The quantity announced is the line's, not the one being typed into the order.
    expect(said).toContain('garde les 100 saisies');
  });

  it('stops warning once the lots already decide the quantity', async () => {
    serve({ lines: () => [line({ quantity: '12', quantityFromLots: true })] });
    const dialog = await openDialog();

    expect(dialog.textContent).not.toContain("comme lot d'ouverture");
  });
});

describe('a perimeter with no line at all', () => {
  it('does not say there is none while the answer is on the wire', async () => {
    // The two sentences are opposites: "this account holds no line" on an account holding
    // twelve is a sentence the reader would act on.
    get.mockImplementation((path: string) => {
      if (path.startsWith('/movements')) return Promise.resolve(MONTHS);
      if (path === '/positions') return new Promise(() => {});
      return Promise.resolve([]);
    });
    renderTab([account()]);
    await settle();
    await click('Enregistrer un ordre');

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toContain("un ordre s'enregistre toujours sur une ligne");
    expect(dialog.textContent).toContain('Chargement');
    expect(within(dialog).queryByRole('link')).toBeNull();
  });

  it('says why there is nothing to pick, and leads where a line is created', async () => {
    serve({ lines: () => [], months: { total: 0, months: [] } });
    const dialog = await openDialog();

    expect(dialog.textContent).toContain("un ordre s'enregistre toujours sur une ligne");
    const way = within(dialog).getByRole('link', {
      name: 'Ajouter une ligne dans PEA Parquet Direct',
    });
    // The form this account's Lignes tab already offers, with the account picked: one
    // door in the product creates a line.
    expect(way.getAttribute('href')).toBe('/ajouter/titres?account=acc-1');
    // And no order field, since there would be nothing to attach it to.
    expect(document.getElementById('lot-add-date')).toBeNull();
  });
});
