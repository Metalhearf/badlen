import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';

installLocalStorage();

const { get, post } = await import('../test/doubles/api');

const { TransactionDialog } = await import('./TransactionDialog');
const i18n = (await import('../i18n')).default;

type TxRow = import('../lib/movements').TxRow;

const ACCOUNTS = [{ id: 'a1', name: 'Compte courant', archived: false }];
const CATEGORIES = [{ id: 'c-health', name: 'Santé', parentId: null }];

const onSaved = vi.fn();
const onClose = vi.fn();

function open(tx: TxRow | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TransactionDialog
        tx={tx}
        accounts={ACCOUNTS}
        categories={CATEGORIES}
        onClose={onClose}
        onSaved={onSaved}
      />
    </QueryClientProvider>,
  );
}

const amount = () => screen.getByLabelText('Montant') as HTMLInputElement;
const type = (value: string) => fireEvent.change(amount(), { target: { value } });
const chip = (name: 'Entrée' | 'Sortie') => screen.getByRole('button', { name });
const pressed = () => ({
  in: chip('Entrée').getAttribute('aria-pressed'),
  out: chip('Sortie').getAttribute('aria-pressed'),
});

beforeAll(async () => {
  get.mockResolvedValue({});
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * An amount with no sign used to be a receipt, in silence.
 *
 * `42,50` under `Santé` entered the journal as money coming in, and nothing on the form
 * said so: the only words about the sign anywhere were in the box's own placeholder,
 * gone as soon as a digit was typed. Someone filing a month of groceries could invert
 * their whole budget without ever being told. The two buttons here are the two the
 * filter bar directly above the list already had, so the form and the filter it feeds
 * ask one question one way.
 */
describe('which way the money goes', () => {
  it('says nothing before an amount is typed', () => {
    open();
    expect(pressed()).toEqual({ in: 'false', out: 'false' });
  });

  it('reads the direction off the amount, both ways', () => {
    open();
    type('42,50');
    expect(pressed()).toEqual({ in: 'true', out: 'false' });
    type('-42,50');
    expect(pressed()).toEqual({ in: 'false', out: 'true' });
  });

  it('is silent about a zero, which is neither', () => {
    open();
    type('0');
    expect(pressed()).toEqual({ in: 'false', out: 'false' });
  });

  it('is silent about what is not an amount yet', () => {
    open();
    // The sign alone, typed first when entering an expense. "42," is no longer this case:
    // a trailing separator reads as 42, as in every other amount field.
    type('-');
    expect(pressed()).toEqual({ in: 'false', out: 'false' });
  });

  it('puts the sign on the amount when a button is pressed', () => {
    open();
    type('42,50');
    fireEvent.click(chip('Sortie'));
    expect(amount().value).toBe('-42,50');
    expect(pressed()).toEqual({ in: 'false', out: 'true' });

    fireEvent.click(chip('Entrée'));
    expect(amount().value).toBe('42,50');
    expect(pressed()).toEqual({ in: 'true', out: 'false' });
  });

  it('saves what the pressed button says, not what was typed', async () => {
    open();
    type('42,50');
    fireEvent.change(screen.getByLabelText('Libellé'), { target: { value: 'Pharmacie' } });
    fireEvent.click(chip('Sortie'));
    await act(async () => {
      fireEvent.click(screen.getByText('Enregistrer'));
    });

    const [path, body] = post.mock.calls.at(-1)!;
    expect(path).toBe('/transactions');
    // A decimal string all the way down: nothing on this path goes through `Number()`.
    expect((body as { amount: string }).amount).toBe('-42.50');
  });

  it('opens on the direction an operation being edited already has', () => {
    open({
      id: 't1',
      date: '2026-10-01',
      amount: '-12.30',
      label: 'Pharmacie',
      type: null,
      accountId: 'a1',
      accountName: 'Compte courant',
      categoryId: 'c-health',
    });
    expect(pressed()).toEqual({ in: 'false', out: 'true' });
  });
});
