import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../../../test/localStorage';
import { installMatchMedia } from '../../../test/matchMedia';

installLocalStorage();
installMatchMedia();

const { get, post } = await import('../../../test/doubles/api');
const { AutoCategorizeButton } = await import('./AutoCategorizeButton');
const i18n = (await import('../../../i18n')).default;

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  });

const CATEGORIES = [
  { id: 'daily', name: 'Vie quotidienne', parentId: null },
  { id: 'food', name: 'Alimentation', parentId: 'daily' },
  { id: 'out', name: 'Loisirs et sorties', parentId: null },
];

const proposal = (id: string, label: string, over: object = {}) => ({
  id,
  date: '2026-01-05',
  amount: '-20',
  currency: 'EUR',
  label,
  type: null,
  accountId: 'a1',
  accountName: 'Compte courant',
  categoryId: 'food',
  categoryName: 'Vie quotidienne > Alimentation',
  matchedBy: 'keyword',
  match: label.split(' ')[1],
  stamp: `stamp-${id}`,
  ...over,
});

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function open(proposals: object[]) {
  get.mockResolvedValue(proposals);
  const onCategorized = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AutoCategorizeButton categories={CATEGORIES} onCategorized={onCategorized} />
    </QueryClientProvider>,
  );
  await act(async () => {
    screen.getByRole('button', { name: /catégoriser automatiquement/i }).click();
  });
  await settle();
  return onCategorized;
}

describe('the reviewed automatic categorization', () => {
  it('says there is nothing to propose rather than opening an empty list', async () => {
    await open([]);
    expect(get).toHaveBeenCalledWith('/transactions/auto-categorize/preview');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/aucune opération non catégorisée/i);
  });

  it('writes only the lines kept, under the category the reader picked', async () => {
    const onCategorized = await open([
      proposal('t1', 'CB FRANPRIX 1024'),
      proposal('t2', 'CB MONOPRIX 77'),
      proposal('t3', 'RETRAIT DAB', { categoryId: null, categoryName: 'Mouvements internes' }),
    ]);
    const dialog = screen.getByRole('dialog');
    // The proposal is shown, the not-yet-created category included.
    expect(within(dialog).getByText('Mouvements internes')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('checkbox', { name: /CB MONOPRIX 77/ }));
    fireEvent.click(within(dialog).getByRole('combobox', { name: /catégorie de CB FRANPRIX/i }));
    fireEvent.click(screen.getByRole('option', { name: /Loisirs et sorties/ }));
    expect(within(dialog).getByText('2 sur 3 retenues')).toBeTruthy();

    post.mockResolvedValue({ categorized: 2, stale: 0 });
    await act(async () => {
      within(dialog).getByRole('button', { name: 'Catégoriser 2 opérations' }).click();
    });
    await settle();

    expect(post).toHaveBeenCalledWith('/transactions/auto-categorize/apply', {
      choices: [
        { id: 't1', stamp: 'stamp-t1', categoryId: 'out' },
        { id: 't3', stamp: 'stamp-t3' },
      ],
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onCategorized).toHaveBeenCalledOnce();
    expect(screen.getByRole('status').textContent).toBe('2 opérations catégorisées');
  });

  it('closes on Annuler without writing anything', async () => {
    const onCategorized = await open([proposal('t1', 'CB FRANPRIX 1024')]);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('checkbox', { name: /CB FRANPRIX/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(post).not.toHaveBeenCalled();
    expect(onCategorized).not.toHaveBeenCalled();
  });
});
