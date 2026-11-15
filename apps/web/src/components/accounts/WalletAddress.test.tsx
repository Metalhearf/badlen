import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { put, del, ApiError } = await import('../../test/doubles/api');

const { WalletAddress, UNLINK_DELAY_MS } = await import('./WalletAddress');
const i18n = (await import('../../i18n')).default;
type AccountRow = import('../../lib/accounts').AccountRow;

/** Linking an address to a wallet typed by hand, and unlinking it. */

const ADDRESS = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';

function account(over: Partial<AccountRow> = {}): AccountRow {
  return {
    id: 'acc-1',
    name: 'Froid',
    type: 'crypto_wallet',
    institution: null,
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'crypto' as const,
    valueEur: '1200.00',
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
    balanceAsOf: null,
    unpricedHoldings: 0,
    pricedHoldings: 1,
    chain: null,
    ...over,
  };
}

const onChanged = vi.fn();
const label = (key: string) => i18n.t(`wealth:accounts.address.${key}`);
// getByText folds the DOM's narrow no-break spaces into plain ones, but not the string asked for.
const said = (key: string) => label(key).replace(/\s+/g, ' ');

function renderCard(over: Partial<AccountRow> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WalletAddress account={account(over)} onChanged={onChanged} />
    </QueryClientProvider>,
  );
}

async function settle(fire: () => void) {
  await act(async () => {
    fire();
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function linkWith(address: string) {
  await settle(() => fireEvent.click(screen.getByRole('button', { name: label('link') })));
  await submitAddress(address);
}

async function submitAddress(address: string) {
  fireEvent.change(screen.getByLabelText(i18n.t('wealth:addCryptoWallet.address')), {
    target: { value: ` ${address} ` },
  });
  await settle(() => fireEvent.click(screen.getByRole('button', { name: label('submit') })));
}

describe('a wallet given an address', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('draws nothing on another kind of account', () => {
    renderCard({ type: 'pea', assetClass: 'equities' });
    expect(screen.queryByText(label('title'))).toBeNull();
  });

  it('says what linking changes before it is done, then links', async () => {
    put.mockResolvedValue({});
    renderCard();
    expect(screen.getByText(said('manual'))).toBeTruthy();

    await settle(() => fireEvent.click(screen.getByRole('button', { name: label('link') })));
    expect(screen.getByText(said('confirm'))).toBeTruthy();
    expect(put).not.toHaveBeenCalled();

    await submitAddress(ADDRESS);
    expect(put).toHaveBeenCalledWith('/accounts/acc-1/address', { chain: 'BTC', address: ADDRESS });
    expect(onChanged).toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe(label('linked'));
  });

  it('keeps a phone keyboard from capitalising a bc1 address', async () => {
    renderCard();
    await settle(() => fireEvent.click(screen.getByRole('button', { name: label('link') })));
    const field = screen.getByLabelText(i18n.t('wealth:addCryptoWallet.address'));
    expect(field.getAttribute('autocapitalize')).toBe('none');
  });

  it('keeps the form and says why when the address is refused', async () => {
    put.mockRejectedValue(new ApiError(400, 'Adresse BTC invalide : nope'));
    renderCard();

    await linkWith('nope');

    expect(screen.getByRole('alert').textContent).toBe('Adresse BTC invalide : nope');
    expect(screen.getByRole('button', { name: label('submit') })).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('names the wallet that already reads the address', async () => {
    put.mockRejectedValue(new ApiError(409, 'Le portefeuille « Lu » suit déjà cette adresse.'));
    renderCard();

    await linkWith(ADDRESS);

    expect(screen.getByRole('alert').textContent).toContain('« Lu »');
  });

  it('unlinks a wallet read off a chain once its undo has passed', async () => {
    vi.useFakeTimers();
    del.mockResolvedValue({});
    renderCard({ chain: 'ETH' });
    expect(screen.getByText(said('readOn').replace('{{chain}}', 'Ethereum'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: label('link') })).toBeNull();

    act(() => fireEvent.click(screen.getByRole('button', { name: label('unlink') })));
    expect(screen.getByRole('status').textContent).toBe(label('unlinking'));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: label('undo') }));
    expect(del).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTimeAsync(UNLINK_DELAY_MS));
    expect(del).toHaveBeenCalledWith('/accounts/acc-1/address');
    expect(onChanged).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('keeps the address when the reader undoes the unlink', () => {
    vi.useFakeTimers();
    renderCard({ chain: 'ETH' });
    act(() => fireEvent.click(screen.getByRole('button', { name: label('unlink') })));
    act(() => fireEvent.click(screen.getByRole('button', { name: label('undo') })));
    act(() => vi.advanceTimersByTime(UNLINK_DELAY_MS));

    expect(del).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: label('unlink') }));
    vi.useRealTimers();
  });

  it('still unlinks when the reader leaves before the delay is out', async () => {
    del.mockResolvedValue({});
    const { unmount } = renderCard({ chain: 'ETH' });
    act(() => fireEvent.click(screen.getByRole('button', { name: label('unlink') })));
    unmount();
    await act(async () => {});
    expect(del).toHaveBeenCalledWith('/accounts/acc-1/address');
  });

  it('offers nothing to write on an archived wallet', () => {
    renderCard({ archived: true });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
