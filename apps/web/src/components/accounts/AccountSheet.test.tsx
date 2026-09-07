import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const patch = vi.fn();

vi.mock('../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: (path: string, body: unknown) => patch(path, body) },
  ApiError: class ApiError extends Error {},
}));

const { AccountSheet } = await import('./AccountSheet');
const i18n = (await import('../../i18n')).default;
type AccountRow = import('../../lib/accounts').AccountRow;

/**
 * The Details tab's sheet: the five facts an account carries, and what it takes to
 * change the three of them that can be changed.
 *
 * Two things are worth holding here rather than trusting to a reading of the component.
 * The IBAN is masked until somebody asks for it, which is the whole of what "stored in
 * the clear" is paid for; and the checksum runs before the request, so a mistyped digit
 * is a sentence under the field rather than a 400 the reader has to interpret.
 */

const IBAN = 'FR7630006000011234567890189';

function account(over: Partial<AccountRow> = {}): AccountRow {
  return {
    id: 'acc-1',
    name: 'Compte courant',
    type: 'checking',
    institution: 'BoursoBank',
    currency: 'EUR',
    iban: null,
    bic: null,
    assetClass: 'cash' as const,
    valueEur: '2400.00',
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

function renderSheet(over: Partial<AccountRow> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AccountSheet account={account(over)} />
    </QueryClientProvider>,
  );
}

/** The card's text, with every kind of space flattened to one. */
const text = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ') ?? '';

afterEach(() => {
  cleanup();
  patch.mockReset();
});

describe('La fiche du compte', () => {
  it('nomme la banque, la devise et le type, et marque ce qui n est pas renseigne', () => {
    const { container } = renderSheet();
    const read = text(container);
    expect(read).toContain('BoursoBank');
    expect(read).toContain('EUR');
    expect(read).toContain('Compte courant');
    // Five rows whatever the account carries: a sheet that grows a line at a time never
    // tells anybody the field is there to be filled.
    expect(container.querySelectorAll('dt')).toHaveLength(5);
    expect(container.querySelectorAll('dd')).toHaveLength(5);
    // The two nobody has stated read as a dash rather than as an empty cell.
    expect(read.match(/—/g)).toHaveLength(2);
  });

  it('masque l IBAN, et ne le montre en entier que sur demande', async () => {
    const { container } = renderSheet({ iban: IBAN });
    expect(text(container)).toContain('FR76 •••• •••• •••• •••• •••• 189');
    expect(text(container)).not.toContain('3000 6000');

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: i18n.t('wealth:accounts.sheet.ibanShow') }),
      );
    });
    // Whole, and in the groups of four a paper RIB prints, which is how it is checked.
    expect(text(container)).toContain('FR76 3000 6000 0112 3456 7890 189');

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: i18n.t('wealth:accounts.sheet.ibanHide') }),
      );
    });
    expect(text(container)).not.toContain('3000 6000');
  });

  it('refuse un IBAN dont la cle ne tombe pas juste, sans rien envoyer', async () => {
    renderSheet();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('wealth:accounts.sheet.edit') }));
    });
    // One digit off the IBAN above: right country, right length, wrong checksum.
    fireEvent.change(screen.getByLabelText('IBAN'), {
      target: { value: 'FR7630006000011234567890188' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('wealth:save') }));
    });

    expect(screen.getByRole('alert').textContent).toBe(i18n.t('wealth:accounts.sheet.ibanInvalid'));
    expect(patch).not.toHaveBeenCalled();
  });

  it('enregistre les trois champs modifiables, et rien d autre', async () => {
    patch.mockResolvedValue({});
    renderSheet();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('wealth:accounts.sheet.edit') }));
    });
    // The currency and the type are facts here, not fields: nothing converts money in
    // this build, and changing the type would make this a different account.
    expect(screen.queryByLabelText(i18n.t('wealth:accounts.sheet.currency'))).toBeNull();
    expect(screen.queryByLabelText(i18n.t('wealth:accounts.sheet.type'))).toBeNull();

    fireEvent.change(screen.getByLabelText('IBAN'), { target: { value: IBAN } });
    fireEvent.change(screen.getByLabelText('BIC'), { target: { value: 'bnpafrppxxx' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('wealth:save') }));
    });

    expect(patch).toHaveBeenCalledWith('/accounts/acc-1', {
      institution: 'BoursoBank',
      // Grouped as it was typed into: the column stores one normal form whatever
      // arrives, and the API is what puts it there.
      iban: 'FR76 3000 6000 0112 3456 7890 189',
      bic: 'BNPAFRPPXXX',
    });
  });

  it('efface un IBAN sur un champ vide', async () => {
    patch.mockResolvedValue({});
    renderSheet({ iban: IBAN, bic: 'BNPAFRPPXXX' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('wealth:accounts.sheet.edit') }));
    });
    fireEvent.change(screen.getByLabelText('IBAN'), { target: { value: '' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: i18n.t('wealth:save') }));
    });

    expect(patch).toHaveBeenCalledWith(
      '/accounts/acc-1',
      expect.objectContaining({ iban: '', bic: 'BNPAFRPPXXX' }),
    );
  });

  it('n offre pas de modifier un compte archive', () => {
    renderSheet({ archived: true, iban: IBAN });
    expect(screen.queryByRole('button', { name: i18n.t('wealth:accounts.sheet.edit') })).toBeNull();
    // Read all the same, mask and reveal included: archiving closes an account, it does
    // not hide what it was.
    expect(
      screen.getByRole('button', { name: i18n.t('wealth:accounts.sheet.ibanShow') }),
    ).toBeTruthy();
  });
});
