import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';

const { get, post, patch, del } = await import('../../test/doubles/api');

const { AccountContents } = await import('./AccountContents');
const { HeldLinesOverview } = await import('./HeldLinesOverview');
const i18n = (await import('../../i18n')).default;

/**
 * A line's panel: what it shows, and what it no longer carries.
 *
 * An order is a movement of the account and lives on the Mouvements tab
 * (`OrderRecording.test.tsx`); a repair is a gesture on the line and lives behind the
 * pencil on its row (`LineCorrection.test.tsx`). What is left here is a reading, and this
 * file is what stops a form coming back to stack on top of it.
 *
 * The door driven here is an account's Lignes tab; the other one opens the same component
 * with the same props.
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
};

/** Two curve points and one order marked on them, which is what GET /positions/:id gives. */
const DETAIL = {
  history: [
    { date: '2026-01-01', value: 18000 },
    { date: '2026-08-01', value: 20000 },
  ],
  lots: [
    {
      id: 'l0',
      date: '2026-01-02',
      type: 'buy',
      quantity: 20,
      unitPrice: 100,
      amount: 2000,
      opening: true,
    },
    {
      id: 'l1',
      date: '2026-03-12',
      type: 'buy',
      quantity: 60,
      unitPrice: 150,
      amount: 9000,
      opening: false,
    },
    {
      id: 'l2',
      date: '2026-05-20',
      type: 'sell',
      quantity: 10,
      unitPrice: 180,
      amount: 1800,
      opening: false,
    },
  ],
};

function serve(detail: typeof DETAIL = DETAIL) {
  get.mockImplementation((path: string) => {
    if (path === '/positions') {
      return Promise.resolve({
        summary: { unrealized: '5000.00', realized: null, total: null },
        positions: [LINE],
        pricing: { pricedHoldings: 1, unpricedHoldings: 0, asOf: null },
      });
    }
    if (path === '/positions/h1') return Promise.resolve(detail);
    if (path === '/positions/h1/composition') return Promise.resolve(null);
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

/** The address the screen is at, and the browser's Back button. */
function Browser() {
  const { search } = useLocation();
  const navigate = useNavigate();
  return (
    <button type="button" data-search={search} onClick={() => void navigate(-1)}>
      Précédent
    </button>
  );
}

const address = () => screen.getByText('Précédent').dataset.search;

async function mount(at = '/', screenUnder = <AccountContents account={ACCOUNT as never} />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={['/comptes', at]}>
      <QueryClientProvider client={client}>
        {screenUnder}
        <Browser />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  await settle();
}

/** What a reader does: open the line by its name, from the tab that lists it. */
async function openPanel() {
  await mount();
  await act(async () => {
    screen.getByRole('button', { name: /^Mappemonde Actions.*, ouvrir la ligne$/ }).click();
  });
  await settle();
  return screen.getByRole('dialog');
}

describe('the name of the line opens a reading of the line', () => {
  it('names the security, its curve and its composition', async () => {
    serve();
    const panel = await openPanel();
    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain('Mappemonde Actions');
    expect(said).toContain('Évolution de la valeur');
    // The composition asks its own route, which has nothing for this security: it then draws
    // nothing at all, which is the answer and not an unexplained blank.
    expect(get.mock.calls.flat()).toContain('/positions/h1/composition');
  });

  /**
   * The panel gives the quantity, the cost and the gain next to the curve, not only the curve.
   */
  it('opens on what the line holds, what it cost and what it gained', async () => {
    serve();
    const panel = await openPanel();
    const said = panel.textContent?.replace(/[\s\u202f\u00a0]+/g, ' ') ?? '';

    expect(said).toContain('Quantité100');
    expect(said).toContain("Prix de revient15 000,00 €150,00 € l'unité");
    expect(said).toContain('Valeur20 000,00 €');
    expect(said).toContain('Plus-value+5 000,00 €');
    expect(said).toContain('33,33 %');
  });

  it('lists the orders behind the line, with the side, quantity, price and amount', async () => {
    serve();
    const panel = await openPanel();
    const said = panel.textContent?.replace(/[\s\u202f\u00a0]+/g, ' ') ?? '';

    expect(said).toContain('Ordres');
    expect(said).toContain('9 000,00 €Achat de 60 · à 150,00 €');
    expect(said).toContain('1 800,00 €Vente de 10 · à 180,00 €');
  });

  it('shows the five latest orders of a long line and the rest on request', async () => {
    const lots = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`,
      date: `2026-0${i + 1}-10`,
      type: 'buy' as const,
      quantity: i + 1,
      unitPrice: 100,
      amount: (i + 1) * 100,
      opening: false,
    }));
    serve({ ...DETAIL, lots });
    const panel = await openPanel();
    const said = () => panel.textContent?.replace(/[\s\u202f\u00a0]+/g, ' ') ?? '';

    expect(said()).toContain('Achat de 8 ·');
    expect(said()).toContain('Achat de 4 ·');
    expect(said()).not.toContain('Achat de 3 ·');
    expect(said()).toContain('3 restants');

    fireEvent.click(screen.getByRole('button', { name: /ordres précédents/ }));
    expect(said()).toContain('Achat de 1 ·');
    expect(said()).not.toContain('restants');
  });

  it('says so when the line has no order and keeps the typed figures', async () => {
    serve({ ...DETAIL, lots: [] });
    const panel = await openPanel();
    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';

    expect(said).toContain('Aucun ordre enregistré');
    expect(said).not.toContain('Ordres');
    expect(said).toContain('Quantité');
  });

  it('names the lot made from the typed figures, apart from the orders placed', async () => {
    serve();
    const panel = await openPanel();
    const said = panel.textContent?.replace(/[\s\u202f\u00a0]+/g, ' ') ?? '';

    expect(said).toContain("2 000,00 €Lot d'ouverture de 20 · à 100,00 €");
    expect(said).not.toContain('Achat de 20');
  });

  it("draws the line's mark in front of its name, as the list does", async () => {
    serve();
    const panel = await openPanel();

    // An ETF has no logo: the tile holds the pie, and sits right before the heading.
    const tile = panel.querySelector('h2')?.previousElementSibling;
    expect(tile?.getAttribute('aria-hidden')).toBe('true');
    expect(tile?.querySelector('svg')).not.toBeNull();
  });

  it('carries no form at all: neither an order nor a repair of the line', async () => {
    serve();
    const panel = await openPanel();
    const said = panel.textContent?.replace(/\s+/g, ' ') ?? '';

    // The thread of lots and its add form.
    expect(said).not.toContain('Historique des lots');
    expect(panel.querySelector(':not(.sr-only) > table')).toBeNull();
    expect(document.getElementById('lot-date')).toBeNull();
    // The repair of the line, and the gesture nothing undoes.
    expect(said).not.toContain('Corriger cette ligne');
    expect(document.getElementById('repair-quantity')).toBeNull();
    expect(document.getElementById('repair-ter')).toBeNull();
    expect(screen.queryByRole('button', { name: /supprimer la ligne/i })).toBeNull();
    // And nothing writes from this panel: all three routes stay silent.
    expect(post).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });

  it('closes, and hands the row back where it was', async () => {
    serve();
    await openPanel();

    await act(async () => {
      screen.getByRole('button', { name: 'Fermer' }).click();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole('button', { name: /^Mappemonde Actions.*, ouvrir la ligne$/ }),
    ).toBeTruthy();
  });

  /** The 36px floor on the one gesture of the panel's own frame. */
  it('gives its cross a thumb-sized target', async () => {
    serve();
    await openPanel();

    const classes = screen.getByRole('button', { name: 'Fermer' }).className.split(/\s+/);
    expect(classes).toContain('pointer-coarse:min-h-9');
    expect(classes).toContain('pointer-coarse:min-w-9');
  });

  /**
   * Escape closes the panel, which is the shell's doing and not the panel's: the
   * behaviour of `DialogShell` is held in src/test/dialogFocus.test.tsx, and what this
   * adds is that this panel really hands it something to call. A panel wired to a shell
   * that closes nothing reads the same in the source as one that works.
   */
  it('closes on Escape', async () => {
    serve();
    await openPanel();

    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    });

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the open line is in the address', () => {
  it('opens as a new entry, which the cross walks back over', async () => {
    serve();
    await openPanel();
    expect(address()).toBe('?ligne=h1');

    await act(async () => {
      screen.getByRole('button', { name: 'Fermer' }).click();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(address()).toBe('');
  });

  it('closes on Back instead of leaving the screen', async () => {
    serve();
    await openPanel();

    await act(async () => {
      screen.getByText('Précédent').click();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole('button', { name: /^Mappemonde Actions.*, ouvrir la ligne$/ }),
    ).toBeTruthy();
    expect(address()).toBe('');
  });

  it('reopens from a link, and closing it only drops the parameter', async () => {
    serve();
    await mount('/?ligne=h1');
    expect(screen.getByRole('dialog').textContent).toContain('Mappemonde Actions');

    await act(async () => {
      screen.getByRole('button', { name: 'Fermer' }).click();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    // Replaced rather than walked back: the entry behind a shared link is another screen.
    expect(address()).toBe('');
  });

  it('shows the screen without a panel for a line it does not hold', async () => {
    serve();
    await mount('/?ligne=nope');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole('button', { name: /^Mappemonde Actions.*, ouvrir la ligne$/ }),
    ).toBeTruthy();
  });

  it('opens the same way on the page of every line', async () => {
    serve();
    await mount('/?ligne=h1', <HeldLinesOverview />);
    expect(screen.getByRole('dialog').textContent).toContain('Mappemonde Actions');
  });
});
