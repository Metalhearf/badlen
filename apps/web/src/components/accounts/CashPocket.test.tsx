import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { readerInZone } from '../../test/timeZone';

const { get, post } = await import('../../test/doubles/api');
const { formatEur } = await import('../../lib/format');
const { renderDateInput } = await import('../../lib/date');
const { formatDate } = await import('../../lib/preferences');

const { AccountContents } = await import('./AccountContents');
const i18n = (await import('../../i18n')).default;

/**
 * The cash an envelope holds beside its lines, as the account's first tab draws it: a
 * row of the same table as the lines, with the same pencil onto the form that states a
 * new figure for it.
 *
 * The distinction being checked is the one a single `ManualBalance` column would hide:
 * the same row is the whole account on a passbook, the cash beside the securities on a
 * PEA, and neither on an assurance-vie, whose euro fund is a support and not a waiting
 * room. Three types, three sentences, one column.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
});

/**
 * The two routes this tab reads: the lines of the whole reader, filtered to this account,
 * and the dated balances of the account. Both answer empty here, because what is under
 * test is what the tab says about the cash and not what it says about a security.
 */
beforeEach(() => {
  get.mockImplementation((path: string) =>
    Promise.resolve(path === '/positions' ? { positions: [] } : []),
  );
});

function account(over: Record<string, unknown>) {
  return {
    id: 'acc-1',
    name: 'PEA Parquet Direct',
    type: 'pea',
    institution: 'Parquet Direct',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'equities' as const,
    valueEur: '8058.35',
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
    balanceAsOf: '2026-08-03',
    cashEur: '58.35',
    unpricedHoldings: 0,
    pricedHoldings: 1,
    foreignCurrency: [],
    ...over,
  };
}

function renderTab(over: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A router around it: the foot of the lines table is the link that adds one, and a
  // `Link` outside a router throws before anything is drawn.
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccountContents account={account(over) as never} />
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

function text(container: HTMLElement) {
  return container.textContent?.replace(/\s+/g, ' ') ?? '';
}

describe('the cash inside an account', () => {
  it('names the pocket and its amount as a row of the lines table', async () => {
    const { container } = renderTab({});
    await settle();

    const said = text(container);
    expect(said).toContain('Espèces');
    expect(said).toContain('58,35');
    // And never the passbook sentence, which says that amount is the account.
    expect(said).not.toContain('Solde de ce compte');

    // The row carries the same pencil as the others, named the same way: that is where a
    // balance is stated, and not on a card under the table.
    expect(screen.getByLabelText('Corriger la ligne Espèces')).toBeTruthy();
    // The form is not on the page until someone asks for it.
    expect(said).not.toContain('Saisir un solde espèces');
  });

  it("opens the form from that row's own pencil", async () => {
    renderTab({});
    await settle();

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Corriger la ligne Espèces'));
    });
    await settle();

    const dialog = screen.getByRole('dialog');
    expect(text(dialog)).toContain('Saisir un solde espèces');
  });

  it('reads back the amount and the day it stated, since the box empties', async () => {
    post.mockResolvedValue({});
    renderTab({});
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Corriger la ligne Espèces'));
    });
    await settle();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Saisir un solde espèces' }));
    fireEvent.change(dialog.querySelector('#account-cash-amount')!, {
      target: { value: '1234,5' },
    });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    });
    await settle();

    const today = formatDate(new Date(), 'iso');
    expect(within(dialog).getByRole('status').textContent).toBe(
      `Solde espèces enregistré\u202f: ${formatEur('1234.5')} au ${renderDateInput(today)}.`,
    );
  });

  describe('dated by default', () => {
    readerInZone('America/New_York');
    afterEach(() => vi.useRealTimers());

    it("on the reader's own day, not UTC's", async () => {
      // 21:00 on the 10th in New York, already the 11th in UTC.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-11T02:00:00.000Z') });
      post.mockResolvedValue({});
      renderTab({});
      await settle();
      await act(async () => {
        fireEvent.click(screen.getByLabelText('Corriger la ligne Espèces'));
      });
      await settle();
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Saisir un solde espèces' }));
      fireEvent.change(dialog.querySelector('#account-cash-amount')!, {
        target: { value: '10' },
      });
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
      });
      expect(post).toHaveBeenCalledWith('/accounts/acc-1/balance', {
        balance: '10',
        date: '2026-11-10',
      });
    });
  });

  it('announces an empty pocket in one sentence, with no amount to read', async () => {
    renderTab({ balanceAsOf: null, cashEur: '0.00', valueEur: '8000.00' });
    await settle();

    await act(async () => {
      fireEvent.click(screen.getByLabelText('Corriger la ligne Espèces'));
    });
    await settle();

    const dialog = screen.getByRole('dialog');
    // What an empty pocket means is behind the mark on the card's own heading.
    expect(within(dialog).getByLabelText(/est vide : tout ce qu'elle vaut/)).toBeTruthy();
    expect(text(dialog)).toContain('Saisir un solde espèces');
  });

  it('lets a life-insurance contract speak of a stated balance and never of cash', async () => {
    const { container } = renderTab({ type: 'av', name: 'Sérénix Horizon 2', cashEur: null });
    await settle();

    const said = text(container);
    expect(said).toContain('un solde saisi à la main');
    expect(said).not.toContain('Espèces');
  });

  it('keeps a passbook the balance that is its account, and invents no cash for it', async () => {
    const { container } = renderTab({ type: 'savings', name: 'Livret A', cashEur: null });
    await settle();

    const said = text(container);
    expect(said).toContain('Solde de ce compte');
    expect(screen.getByLabelText(/Aucune source ne rafraîchit ce montant/)).toBeTruthy();
    expect(said).not.toContain('Espèces');
  });
});
