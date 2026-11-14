import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TxRow } from '../../../lib/movements';

const i18n = (await import('../../../i18n')).default;
const { api } = await import('../../../lib/api');
const { NoteEditor } = await import('./operationControls');

const TX: TxRow = {
  id: 'tx-1',
  date: '2026-03-04',
  amount: '-42.00',
  label: 'Boulangerie',
  type: 'expense',
  accountId: 'acc-1',
  accountName: 'Compte courant',
  categoryId: null,
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the note editor of an operation', () => {
  it('saves on Enter, but not on the Enter that confirms an IME composition', async () => {
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({});
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NoteEditor tx={TX} onClose={onClose} onSaved={() => {}} />
      </QueryClientProvider>,
    );
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: '東京' } });

    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
      fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
      fireEvent.keyDown(box, { key: 'Escape', isComposing: true });
    });
    expect(patch).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => void fireEvent.keyDown(box, { key: 'Enter' }));
    expect(patch).toHaveBeenCalledWith('/transactions/tx-1', { note: '東京' });
  });
});
