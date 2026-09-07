import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();

class FakeApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(),
    post: (path: string) => post(path),
    patch: (path: string, body: unknown) => patch(path, body),
    del: (path: string) => del(path),
  },
  ApiError: FakeApiError,
}));

const { AccountActions } = await import('./AccountActions');
const i18n = (await import('../../i18n')).default;
type AccountRow = import('../../lib/accounts').AccountRow;

/**
 * The three gestures that act on the account rather than on what it holds.
 *
 * They were on every row of the accounts table this screen replaced, and a screen that
 * takes an address takes what could be done at it: what is asserted here is that each
 * one reaches the route that answers it, that the one that cannot be undone asks first
 * and names the account it is about, and that a refresh whose source is down says so
 * instead of leaving the figures looking fresh.
 */

function account(over: Partial<AccountRow> = {}): AccountRow {
  return {
    id: 'acc-1',
    name: 'Livret A',
    type: 'savings',
    institution: 'BoursoBank',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'cash' as const,
    valueEur: '12000.00',
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    openedAt: null,
    openedAtRemovalStrandsProperty: false,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    priceAsOf: null,
    balanceAsOf: '2026-08-01',
    unpricedHoldings: 0,
    pricedHoldings: 0,
    ...over,
  };
}

const onChanged = vi.fn();

function renderActions(over: Partial<AccountRow> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AccountActions account={account(over)} onChanged={onChanged} />
    </QueryClientProvider>,
  );
}

const label = (key: string) => i18n.t(`wealth:accounts.manage.${key}`);

/** A click, plus the macrotask react-query needs to settle the write behind it. */
async function click(el: HTMLElement) {
  await act(async () => {
    fireEvent.click(el);
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('Les gestes qui portent sur le compte lui-meme', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('archive un compte ouvert', async () => {
    patch.mockResolvedValue({});
    renderActions();

    await click(screen.getByRole('button', { name: label('archive') }));

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { archived: true });
    expect(onChanged).toHaveBeenCalled();
  });

  /** One button that flips: the label is where the reader reads the account's state. */
  it('propose de reactiver un compte archive, et pas de l archiver deux fois', async () => {
    patch.mockResolvedValue({});
    renderActions({ archived: true });

    expect(screen.queryByRole('button', { name: label('archive') })).toBeNull();
    await click(screen.getByRole('button', { name: label('unarchive') }));

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', { archived: false });
  });

  it('ne supprime rien avant que le lecteur ait confirme', async () => {
    renderActions();

    await click(screen.getByRole('button', { name: label('delete') }));

    expect(del).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    // The account is named in the question: this is the last screen before it is gone.
    expect(dialog.textContent).toContain('Livret A');
    expect(dialog.textContent).toContain(label('deleteBody'));
  });

  it('supprime le compte une fois la confirmation donnee', async () => {
    del.mockResolvedValue({});
    renderActions();

    await click(screen.getByRole('button', { name: label('delete') }));
    const dialog = screen.getByRole('dialog');
    await click(within(dialog).getByRole('button', { name: label('delete') }));

    expect(del).toHaveBeenCalledWith('/accounts/acc-1');
    expect(onChanged).toHaveBeenCalled();
  });

  it('renonce sans rien effacer', async () => {
    renderActions();

    await click(screen.getByRole('button', { name: label('delete') }));
    await click(screen.getByRole('button', { name: i18n.t('pages:transactions.form.cancel') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(del).not.toHaveBeenCalled();
  });

  /**
   * The refresh is on the one account whose contents are read off a chain. Everywhere
   * else the same route only re-prices lines somebody typed, and the button that does
   * that sits on the line it qualifies.
   */
  it('n offre la synchronisation que sur un portefeuille lu sur une chaine', () => {
    renderActions();
    expect(screen.queryByRole('button', { name: label('sync') })).toBeNull();

    cleanup();
    renderActions({ type: 'crypto_wallet', assetClass: 'crypto' });
    expect(screen.getByRole('button', { name: label('sync') })).toBeTruthy();
  });

  it('synchronise le portefeuille', async () => {
    post.mockResolvedValue({});
    renderActions({ type: 'crypto_wallet', assetClass: 'crypto' });

    await click(screen.getByRole('button', { name: label('sync') }));

    expect(post).toHaveBeenCalledWith('/accounts/acc-1/sync');
    expect(onChanged).toHaveBeenCalled();
  });

  /**
   * A 503 naming the explorer, dropped on the floor, makes a refresh that changed
   * nothing look exactly like one that worked, on a screen whose whole job is to say
   * how current a figure is.
   */
  it('dit pourquoi une synchronisation a echoue, a voix haute', async () => {
    post.mockRejectedValue(new FakeApiError(503, 'Explorateur indisponible.'));
    renderActions({ type: 'crypto_wallet', assetClass: 'crypto' });

    await click(screen.getByRole('button', { name: label('sync') }));

    const said = screen.getByRole('alert');
    expect(said.textContent).toBe('Explorateur indisponible.');
  });
});
