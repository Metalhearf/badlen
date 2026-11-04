import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import type { AccountRow } from '../lib/accounts';

installLocalStorage();

const { get, post } = await import('../test/doubles/api');
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { username: 'bill', isDemo: false } }));
const { BankNotices, BankLinkCard } = await import('./BankSync');

const BANK = { name: 'Banque Fictive', country: 'FR' };
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const linked = (validUntil: string, over: object = {}) => ({
  id: 'acc',
  linked: true,
  bank: BANK,
  validUntil,
  choices: [],
  lastRead: null,
  reconnect: false,
  gap: null,
  ...over,
});
const KEY = { '/credentials': [{ provider: 'enablebanking', readable: true }] };

const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

let root: HTMLElement;
let search = '';
const text = (key: string, values?: Record<string, string>) => i18n.t(key, values);
const button = (label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

function Where() {
  search = useLocation().search;
  return null;
}

function answer(status: unknown, routes: Record<string, unknown> = {}) {
  get.mockImplementation(async (path: string) =>
    path === '/bank-sync' ? status : (routes[path] ?? []),
  );
}

async function mount(ui: React.ReactNode, at = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        {ui}
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  ).container;
  await settle();
}

const checking = { id: 'acc', type: 'checking' } as AccountRow;

describe('bank connection screens', () => {
  const assign = vi.fn();
  beforeEach(async () => {
    get.mockReset();
    post.mockReset();
    assign.mockReset();
    vi.stubGlobal('location', { ...window.location, assign });
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('draws nothing at all while the option is off', async () => {
    answer({ enabled: false, accounts: [] });
    await mount(
      <>
        <BankNotices />
        <BankLinkCard account={checking} />
      </>,
      '/?banque=reliee',
    );
    expect(root.textContent).toBe('');
  });

  it('says what the bank answered, and forgets it once closed', async () => {
    answer({ enabled: true, accounts: [] });
    await mount(<BankNotices />, '/?banque=refusee');
    expect(root.textContent).toContain(text('bankSync.outcome.refusee'));
    await act(async () => {
      fireEvent.click(root.querySelector(`[aria-label="${text('bankSync.dismiss')}"]`)!);
    });
    expect(search).toBe('');
    expect(root.textContent).toBe('');
  });

  it('asks which current account this is, and links the one picked', async () => {
    answer({
      enabled: true,
      accounts: [
        {
          id: 'acc',
          linked: false,
          bank: BANK,
          validUntil: null,
          choices: [
            { uid: 'u-1', name: null },
            { uid: 'u-2', name: 'Joint' },
          ],
        },
      ],
    });
    await mount(<BankNotices />, '/?banque=plusieurs');
    expect(root.textContent).toContain(text('bankSync.unnamed', { n: '1' }));
    await act(async () => {
      fireEvent.click(root.querySelector('input[value="u-2"]')!);
      fireEvent.click(button(text('bankSync.link'))!);
    });
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/acc/link', { uid: 'u-2' });
    expect(search).toBe('');
  });

  it('warns two weeks before the consent ends, and renews it at the same bank', async () => {
    answer({ enabled: true, accounts: [linked(day(20))] });
    await mount(<BankNotices />);
    expect(root.textContent).toBe('');
    cleanup();

    answer({ enabled: true, accounts: [linked(day(10))] });
    post.mockResolvedValue({ url: 'https://bank.test/authorize' });
    await mount(<BankNotices />);
    expect(root.textContent).toContain(text('bankSync.endingTitle'));
    await act(async () => fireEvent.click(button(text('bankSync.renew'))!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/acc/auth', BANK);
    expect(assign).toHaveBeenCalledWith('https://bank.test/authorize');
  });

  it('shows an ended consent as an account to reconnect', async () => {
    answer(
      { enabled: true, accounts: [linked(day(-1))] },
      { '/credentials': [{ provider: 'enablebanking', readable: true }] },
    );
    await mount(<BankLinkCard account={checking} />);
    expect(root.textContent).toContain(`${BANK.name} a pris fin le`);
    expect(button(text('bankSync.reconnect'))).toBeDefined();
  });

  it('reads the bank on demand and says how many lines came in', async () => {
    answer({ enabled: true, accounts: [linked(day(90), { lastRead: day(-1) })] }, KEY);
    post.mockResolvedValue({ imported: 3 });
    await mount(<BankLinkCard account={checking} />);
    expect(root.textContent).toContain('Dernière lecture le');
    await act(async () => fireEvent.click(button(text('bankSync.sync'))!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/acc/sync');
    expect(root.querySelector('[role="status"]')!.textContent).toBe(
      i18n.t('bankSync.synced', { count: 3 }),
    );
  });

  it('shows the bank balance beside, and calls a lasting gap a possible missing line', async () => {
    const gap = { bank: '57.50', difference: '-30.00', since: day(-2), lasting: false };
    answer({ enabled: true, accounts: [linked(day(90), { gap })] }, KEY);
    await mount(<BankLinkCard account={checking} />);
    expect(root.textContent).toContain("n'a pas encore listé toutes ses opérations");
    cleanup();

    answer({ enabled: true, accounts: [linked(day(90), { gap: { ...gap, lasting: true } })] }, KEY);
    await mount(<BankLinkCard account={checking} />);
    expect(root.textContent).toContain('Une opération manque peut-être');
  });

  it('says a consent the bank withdrew early, on the card and above the page', async () => {
    answer({ enabled: true, accounts: [linked(day(90), { reconnect: true })] }, KEY);
    await mount(
      <>
        <BankNotices />
        <BankLinkCard account={checking} />
      </>,
    );
    expect(root.textContent).toContain(text('bankSync.endedTitle'));
    expect(root.textContent).toContain(`La banque a retiré l'accès de Badlen à ${BANK.name}`);
    expect(button(text('bankSync.sync'))).toBeUndefined();
  });

  it('sends to the key first, then offers the banks of the country chosen', async () => {
    answer({ enabled: true, accounts: [] });
    await mount(<BankLinkCard account={checking} />);
    expect(root.querySelector('a[href="/reglages/acces"]')).not.toBeNull();
    cleanup();

    answer(
      { enabled: true, accounts: [] },
      {
        '/credentials': [{ provider: 'enablebanking', readable: true }],
        '/bank-sync/banks?country=FR': ['Banque Fictive', 'Autre Banque'],
      },
    );
    post.mockResolvedValue({ url: 'javascript:alert(1)' });
    await mount(<BankLinkCard account={checking} />);
    await act(async () => fireEvent.click(button(text('bankSync.connect'))!));
    await settle();
    await act(async () => {
      fireEvent.change(root.querySelector('#bank-search-acc')!, { target: { value: 'fict' } });
    });
    expect(button('Autre Banque')).toBeUndefined();
    await act(async () => fireEvent.click(button('Banque Fictive')!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/acc/auth', BANK);
    // Only the bank's own https page is ever opened.
    expect(assign).not.toHaveBeenCalled();
  });

  it('offers nothing on an account that is not a current one', async () => {
    answer({ enabled: true, accounts: [] });
    await mount(<BankLinkCard account={{ id: 'pea', type: 'pea' } as AccountRow} />);
    expect(root.textContent).toBe('');
  });
});
