import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Chip } from './ui';

// A Chip inside EventDialog, TransactionDialog and AddCryptoWalletCard submitted the form
// it sat in, saving edits and posting half-typed events.
describe('Chip in a form', () => {
  afterEach(cleanup);

  it('does not submit the form it sits in unless it is told to', () => {
    const submit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={submit}>
        <Chip>Mois</Chip>
        <Chip type="submit">Envoyer</Chip>
      </form>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mois' }));
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(submit).toHaveBeenCalledOnce();
  });
});
