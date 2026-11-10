import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../test/localStorage';
import { readerInZone } from '../test/timeZone';

installLocalStorage();

const { get, post } = await import('../test/doubles/api');

const { TransactionDialog } = await import('./TransactionDialog');
const i18n = (await import('../i18n')).default;

const ACCOUNTS = [{ id: 'a1', name: 'Compte courant', archived: false }];

function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TransactionDialog
        tx={null}
        accounts={ACCOUNTS}
        categories={[]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    </QueryClientProvider>,
  );
}

const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => fireEvent.change(box(label), { target: { value } });
const save = () => screen.getByRole('button', { name: 'Enregistrer' });

beforeAll(async () => {
  get.mockResolvedValue({});
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('entering an operation', () => {
  it('is sent by Enter in the label', async () => {
    open();
    type('Montant', '-12,50');
    type('Libellé', 'Boulangerie');
    const form = box('Libellé').form;
    expect(form).not.toBeNull();
    await act(async () => form!.requestSubmit());
    expect(post).toHaveBeenCalledWith(
      '/transactions',
      expect.objectContaining({ accountId: 'a1', amount: '-12.50', label: 'Boulangerie' }),
    );
  });

  // Greyed until complete, it never said which box was missing.
  it('keeps Save lit on an empty form and lets the browser name the missing box', async () => {
    open();
    expect(save().hasAttribute('disabled')).toBe(false);
    await act(async () => box('Libellé').form!.requestSubmit());
    expect(post).not.toHaveBeenCalled();
    expect(box('Montant').validity.valueMissing).toBe(true);
  });

  // It used to be said under the note, three boxes away, with the focus left where it was.
  it('says an amount it cannot read under the amount, and puts the focus there', async () => {
    open();
    type('Montant', '12,345');
    type('Libellé', 'Boulangerie');
    save().focus();
    await act(async () => save().click());
    expect(post).not.toHaveBeenCalled();
    const amount = box('Montant');
    expect(amount.getAttribute('aria-invalid')).toBe('true');
    const said = document.getElementById(
      amount.getAttribute('aria-describedby')!.split(' ').pop()!,
    );
    expect(said?.textContent).toBe(i18n.t('pages:transactions.form.amountInvalid'));
    expect(document.activeElement).toBe(amount);
  });
});

describe('a new operation, dated by default', () => {
  readerInZone('America/New_York');
  afterEach(() => vi.useRealTimers());

  it("falls on the reader's own day, not UTC's", async () => {
    // 21:00 on the 10th in New York, already the 11th in UTC.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-11T02:00:00.000Z') });
    open();
    type('Montant', '-12,50');
    type('Libellé', 'Boulangerie');
    await act(async () => box('Libellé').form!.requestSubmit());
    expect(post).toHaveBeenCalledWith(
      '/transactions',
      expect.objectContaining({ date: '2026-11-10' }),
    );
  });
});
