import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, put } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'bill', isDemo: false } }));
const { LetterCard } = await import('./LetterCard');

const LETTER = {
  note: '',
  contacts: '',
  papers: 'Classeur bleu.',
  untracked: '',
  showAmounts: true,
  excluded: [],
  updatedAt: null,
};
const account = (id: string, name: string, archived = false) => ({
  id,
  name,
  type: 'checking',
  institution: 'Banque du Toucan',
  valueEur: '100.00',
  archived,
});

// react-query hands a resolved query over through `setTimeout(cb, 0)`.
const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

let root: HTMLElement;
const button = (label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
const label = (key: string) => i18n.t(`settings:${key}`);

let qc: QueryClient;
async function mount() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <LetterCard />
    </QueryClientProvider>,
  ).container;
  await settle();
}

describe('the letter to the relatives', () => {
  beforeEach(async () => {
    get.mockReset();
    put.mockReset();
    get.mockImplementation(async (path: string) =>
      path === '/hand-over'
        ? LETTER
        : [account('a1', 'Compte courant'), account('a2', 'Livret A'), account('a3', 'Clos', true)],
    );
    put.mockImplementation(async (_path: string, body?: unknown) => ({
      ...(body as object),
      updatedAt: '2026-10-29T10:00:00.000Z',
    }));
    await act(() => i18n.changeLanguage('fr'));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('offers the open accounts ticked, and saves the ones the reader leaves out', async () => {
    await mount();
    const boxes = [...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    expect(boxes.map((b) => b.closest('label')!.textContent)).toEqual([
      expect.stringContaining('Compte courant'),
      expect.stringContaining('Livret A'),
    ]);
    expect(boxes.every((b) => b.checked)).toBe(true);
    expect(button(label('letter.save')).disabled).toBe(true);

    await act(async () => boxes[1]!.click());
    await act(async () => button(label('letter.save')).click());

    const { updatedAt: _, ...sent } = LETTER;
    expect(put).toHaveBeenCalledWith('/hand-over', { ...sent, excluded: ['a2'] });
    expect(root.textContent).toContain(label('letter.saved'));
  });

  it('keeps unsaved typing across a remount, and sets Save under the text fields', async () => {
    await mount();
    const field = root.querySelector<HTMLTextAreaElement>('#letter-contacts')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(field, 'Camille, 06 00 00 00 00');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = button(label('letter.save'));
    const lastField = root.querySelector('#letter-untracked')!;
    expect(lastField.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      root.querySelector('#letter-accounts')!.compareDocumentPosition(save) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();

    // A tab change unmounts the card; the same cache brings it back.
    cleanup();
    root = render(
      <QueryClientProvider client={qc}>
        <LetterCard />
      </QueryClientProvider>,
    ).container;
    await settle();
    expect(root.querySelector<HTMLTextAreaElement>('#letter-contacts')!.value).toBe(
      'Camille, 06 00 00 00 00',
    );
  });

  it('saves what is typed before opening the letter in a tab of its own', async () => {
    const tab = { location: { href: '' }, close: vi.fn() };
    vi.stubGlobal(
      'open',
      vi.fn(() => tab),
    );
    await mount();

    await act(async () => root.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    await act(async () => button(label('letter.open')).click());

    expect(put).toHaveBeenCalledOnce();
    expect(tab.location.href).toBe('/api/hand-over/letter?lang=fr');
  });

  it('says the letter did not load rather than drawing a skeleton for ever', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/accounts') throw new Error('down');
      return LETTER;
    });
    await mount();
    expect(root.querySelector('[role="alert"]')!.textContent).toContain(i18n.t('loadError.title'));
  });
});
