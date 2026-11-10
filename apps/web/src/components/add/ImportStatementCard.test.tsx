import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { post, ApiError } = await import('../../test/doubles/api');
const { ImportStatementCard } = await import('./ImportStatementCard');

const accounts = [
  { id: 'acc-1', name: 'Compte joint', type: 'checking', archived: false },
  { id: 'acc-2', name: 'Livret', type: 'savings', archived: false },
] as never;

const template = {
  delimiter: ';',
  header: true,
  date: 0,
  label: 1,
  amount: 2,
  debit: null,
  credit: null,
  dateOrder: 'dmy',
  decimal: ',',
};

const preview = {
  format: 'csv',
  columns: ['Date', 'Libellé', 'Montant'],
  template,
  unread: 1,
  unreadNamed: ['Ligne 4 : "Total" ne se lit pas comme une date.'],
  total: 2,
  new: 1,
  duplicates: 1,
  deleted: 0,
  range: { from: '2026-01-02', to: '2026-01-05' },
  dateOrder: 'dmy',
  dateOrderSettled: true,
  decimalSettled: true,
  overlap: true,
  relabeled: 0,
  lines: [
    {
      date: '2026-01-02',
      amount: '-4.20',
      label: 'Épicerie fine',
      isDuplicate: true,
      isDeleted: false,
    },
    {
      date: '2026-01-05',
      amount: '1200.00',
      label: 'Virement reçu',
      isDuplicate: false,
      isDeleted: false,
    },
  ],
};

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ImportStatementCard accounts={accounts} presetAccountId="acc-1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function drop(name = 'releve.csv', content = 'Date;Libellé;Montant\n') {
  const input = document.querySelector('input[type="file"]')!;
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File([content], name)] } });
  });
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ImportStatementCard', () => {
  it('previews the file it is given, marks what the account holds, and writes on confirmation', async () => {
    post.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/import/statement/preview'
          ? preview
          : { imported: 1, categorized: 1, duplicates: 1, deleted: 0, unread: 1 },
      ),
    );
    wrap();
    await drop();

    expect(await screen.findByText('Virement reçu')).toBeTruthy();
    const [path, body] = post.mock.calls[0]!;
    expect(path).toBe('/import/statement/preview');
    expect(body).toMatchObject({ accountId: 'acc-1' });
    const bytes = Uint8Array.from(atob((body as { file: string }).file), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe('Date;Libellé;Montant\n');
    expect(screen.getByText(/déjà dans le compte/)).toBeTruthy();
    expect(screen.getByText(preview.unreadNamed[0]!)).toBeTruthy();
    expect(
      screen.getByText(/^Ce relevé commence le .+, avant la dernière opération du compte/),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Importer 1 opération' }));
    await screen.findByText(/Opérations importées\s?: 1/);
    expect(post).toHaveBeenLastCalledWith(
      '/import/statement',
      expect.objectContaining({ accountId: 'acc-1', template }),
    );
    // The preview is gone: the same file is not one click away from a second write.
    expect(screen.queryByText('Virement reçu')).toBeNull();
  });

  it('reads the file again under a mapping the reader changes', async () => {
    post.mockResolvedValue(preview);
    wrap();
    await drop();
    await screen.findByText('Virement reçu');

    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1]![1]).toMatchObject({ template: { ...template, header: false } });
  });

  it('warns when no date settles the order of a QIF, and reads it again in the order chosen', async () => {
    post.mockResolvedValue({
      ...preview,
      format: 'qif',
      columns: null,
      template: null,
      dateOrderSettled: false,
      overlap: false,
    });
    wrap();
    await drop('releve.qif', '!Type:Bank\nD10/01/2026\nT-1.00\nPX\n^\n');
    await screen.findByText(
      /^Rien dans ce fichier ne confirme l'ordre dans lequel ses dates sont lues/,
    );

    fireEvent.click(screen.getByRole('button', { name: /^jour, mois, année/ }));
    fireEvent.click(screen.getByRole('option', { name: /^mois, jour, année/ }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1]![1]).toMatchObject({ dateOrder: 'mdy' });
  });

  it('warns when no amount settles the decimal separator', async () => {
    post.mockResolvedValue({ ...preview, decimalSettled: false });
    wrap();
    await drop();
    await screen.findByText(/^Rien dans ce fichier ne confirme le séparateur décimal/);
  });

  it('writes nothing when cancelled', async () => {
    post.mockResolvedValue(preview);
    wrap();
    await drop();
    await screen.findByText('Virement reçu');

    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByText('Virement reçu')).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('refuses a file over the size limit before reading it', async () => {
    wrap();
    const big = new File(['x'], 'enorme.csv');
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 });
    await act(async () => {
      fireEvent.change(document.querySelector('input[type="file"]')!, {
        target: { files: [big] },
      });
    });
    expect(screen.getByRole('alert').textContent).toMatch(/5\s?Mo/);
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps the mapping on screen when the one picked is refused, so it can be undone', async () => {
    post.mockResolvedValueOnce(preview);
    post.mockRejectedValueOnce(new ApiError(400, 'Ce fichier ne se lit pas.'));
    wrap();
    await drop();
    await screen.findByText('Virement reçu');

    fireEvent.click(screen.getByRole('switch'));
    expect((await screen.findByRole('alert')).textContent).toBe('Ce fichier ne se lit pas.');
    expect(screen.getByRole('switch')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Importer 1 opération' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('keeps a second file picked while the first one was being written', async () => {
    let written!: (v: unknown) => void;
    post.mockImplementation((path: string) =>
      path === '/import/statement/preview'
        ? Promise.resolve(preview)
        : new Promise((r) => (written = r)),
    );
    wrap();
    await drop();
    await screen.findByText('Virement reçu');
    fireEvent.click(screen.getByRole('button', { name: 'Importer 1 opération' }));

    await drop('second.csv');
    await screen.findByText('second.csv');
    await act(async () =>
      written({ imported: 1, categorized: 1, duplicates: 1, deleted: 0, unread: 1 }),
    );
    expect(screen.getByText('second.csv')).toBeTruthy();
  });

  it('keeps Cancel shut while the statement is being written', async () => {
    post.mockImplementation((path: string) =>
      path === '/import/statement/preview' ? Promise.resolve(preview) : new Promise(() => {}),
    );
    wrap();
    await drop();
    await screen.findByText('Virement reçu');
    fireEvent.click(screen.getByRole('button', { name: 'Importer 1 opération' }));
    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Annuler' }) as HTMLButtonElement).disabled).toBe(
        true,
      ),
    );
  });
});
