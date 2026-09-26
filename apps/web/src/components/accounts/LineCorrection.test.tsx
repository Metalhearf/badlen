import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const get = vi.fn();
const patch = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: vi.fn(),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const { AccountContents } = await import('./AccountContents');
const { HeldLinesOverview } = await import('./HeldLinesOverview');
const i18n = (await import('../../i18n')).default;

/**
 * Correcting a line from the row that declares it.
 *
 * The correction has only ever had one door in the product, and this file holds it: the
 * pencil on the row itself, which every other list of this application draws. Seven
 * gestures have no other path -- the typed quantity, the invested amount, the fees, the
 * TER, the entry date, the declaration of worthlessness, the deletion of the line -- which
 * is why they are checked here.
 *
 * Both places that list a line are held: an account's Lignes tab, and the view that
 * crosses them. A pencil on one of the two lists alone would be a capability lost on the
 * other.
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
  name: 'PEA Parquet Direct',
  type: 'pea',
  institution: 'Parquet Direct',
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

/** A line of the account, as GET /positions answers it. */
const LINE = {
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

function serve() {
  get.mockImplementation((path: string) => {
    // The overview reads `summary` and `pricing` off the same answer the account's tab
    // filters, so one shape serves both renders.
    if (path === '/positions') {
      return Promise.resolve({
        summary: { unrealized: 5000, realized: null, total: null },
        positions: [LINE],
        pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: null },
      });
    }
    return Promise.resolve([]);
  });
}

function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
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

/**
 * What a reader does: press the pencil on the row, named after the line.
 *
 * Named after it and not simply "correct": a long list of securities would otherwise
 * announce as many buttons carrying one word, with nothing to tell them apart.
 */
async function openCorrection(
  node: React.ReactNode = <AccountContents account={ACCOUNT as never} />,
) {
  serve();
  mount(node);
  await settle();
  await act(async () => {
    screen.getByRole('button', { name: 'Corriger la ligne Mappemonde Actions' }).click();
  });
  return screen.getByRole('dialog');
}

/**
 * The quantity of the line, and not that of an order.
 *
 * Both exist: the quantity held, which the correction form types while no lot decides it,
 * and the quantity of a lot being added. They carry the same word because that is the word
 * for them; their id is what tells them apart, and the fieldset legend is what says so to
 * whoever hears the screen.
 */
function repairQuantity(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>('Quantité', { selector: '#repair-quantity' });
}

describe("correcting a line from the row of the account's own tab", () => {
  it("opens the correction on the row's pencil, and names the security it is about", async () => {
    const dialog = await openCorrection();

    expect(dialog.textContent).toContain('Corriger cette ligne');
    expect(dialog.textContent).toContain('Mappemonde Actions');
  });

  it('offers the seven gestures it is the only door onto', async () => {
    const dialog = await openCorrection();
    const said = dialog.textContent?.replace(/\s+/g, ' ') ?? '';

    // The four hand-typed figures, the entry day, the declaration of worthlessness.
    expect(repairQuantity()).toBeTruthy();
    expect(screen.getByLabelText(/montant investi/i)).toBeTruthy();
    expect(screen.getByLabelText(/frais payés/i)).toBeTruthy();
    expect(screen.getByLabelText(/frais courants/i)).toBeTruthy();
    expect(screen.getByLabelText(/date d'entrée/i)).toBeTruthy();
    expect(said).toContain('Cette ligne ne vaut plus rien');
    // And the deletion, which is the gesture nothing undoes.
    expect(screen.getByRole('button', { name: /supprimer la ligne/i })).toBeTruthy();
  });

  it("writes to the account's route, with the stored values and not the displayed ones", async () => {
    await openCorrection();
    const { fireEvent } = await import('@testing-library/react');

    fireEvent.change(repairQuantity(), { target: { value: '10' } });
    await act(async () => {
      screen.getByRole('button', { name: /^enregistrer$/i }).click();
    });

    expect(patch).toHaveBeenCalledTimes(1);
    const [path, body] = patch.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe('/accounts/acc-1/holdings/h1');
    // The invested amount followed the quantity pro rata, which leaves the cost per unit
    // untouched: that is the false loss this page no longer produces.
    expect(body).toMatchObject({ quantity: '10', costBasis: '1500.00' });
  });
});

/**
 * The second list that shows a line, and the panel's other door: what holds on an
 * account's tab holds here, over the lines of every account at once.
 */
describe('correcting a line from the view of every line', () => {
  it('carries the same pencil, named the same way', async () => {
    const dialog = await openCorrection(<HeldLinesOverview />);

    expect(dialog.textContent).toContain('Corriger cette ligne');
    expect(dialog.textContent).toContain('Mappemonde Actions');
    expect(repairQuantity().value).toBe('100');
  });

  it('writes to the route of the account that holds the line', async () => {
    await openCorrection(<HeldLinesOverview />);
    const { fireEvent } = await import('@testing-library/react');

    fireEvent.change(repairQuantity(), { target: { value: '10' } });
    await act(async () => {
      screen.getByRole('button', { name: /^enregistrer$/i }).click();
    });

    // The account comes from the line and not from the screen: this view crosses envelopes.
    expect(patch.mock.calls[0]![0]).toBe('/accounts/acc-1/holdings/h1');
  });
});
