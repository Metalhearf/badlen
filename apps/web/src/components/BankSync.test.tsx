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
  nextRead: null,
  failure: null,
  reconnect: false,
  gap: null,
  ...over,
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

let root: HTMLElement;
let search = '';
const text = (key: string, values: Record<string, string> = {}) => i18n.t(key, values);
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

  it('says the account is linked when only its first read failed', async () => {
    answer({ enabled: true, accounts: [] });
    await mount(<BankNotices />, '/?banque=lecture-echouee');
    expect(root.textContent).toContain(text('bankSync.outcome.lecture-echouee'));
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
    post.mockResolvedValue({ read: true });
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

  it('says the account picked is linked when only its first read failed', async () => {
    answer({
      enabled: true,
      accounts: [
        {
          id: 'acc',
          linked: false,
          bank: BANK,
          validUntil: null,
          choices: [{ uid: 'u-1', name: null }],
        },
      ],
    });
    post.mockResolvedValue({ read: false });
    await mount(<BankNotices />, '/?banque=plusieurs');
    await act(async () => {
      fireEvent.click(root.querySelector('input[value="u-1"]')!);
      fireEvent.click(button(text('bankSync.link'))!);
    });
    await settle();
    expect(search).toBe('?banque=lecture-echouee');
    expect(root.textContent).toContain(text('bankSync.outcome.lecture-echouee'));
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

  it('keeps on the account one line: its state, and the way to the syncs', async () => {
    answer({ enabled: true, accounts: [linked(day(90), { reconnect: true })] });
    await mount(<BankLinkCard account={checking} />);
    expect(root.textContent).toContain(text('bankSync.linked', { bank: BANK.name }));
    expect(root.textContent).toContain(text('syncs.state.ended'));
    expect(root.querySelector('a[href="/reglages/synchronisations"]')!.textContent).toBe(
      text('syncs.manage'),
    );
    expect(root.querySelector('button')).toBeNull();
    cleanup();

    answer({ enabled: true, accounts: [] });
    await mount(<BankLinkCard account={checking} />);
    expect(root.textContent).toContain(text('bankSync.notLinked'));
    expect(root.querySelector('a[href="/reglages/synchronisations"]')!.textContent).toBe(
      text('syncs.connectThere'),
    );
  });

  it('says a consent that ended early above the page, without blaming the bank', async () => {
    answer({ enabled: true, accounts: [linked(day(90), { reconnect: true })] });
    await mount(<BankNotices />);
    expect(root.textContent).toContain(text('bankSync.endedTitle'));
    expect(root.textContent).toContain(
      `L'accès de Badlen à ${BANK.name} a été interrompu avant son terme`,
    );
  });

  it('offers nothing on an account that is not a current one', async () => {
    answer({ enabled: true, accounts: [] });
    await mount(<BankLinkCard account={{ id: 'pea', type: 'pea' } as AccountRow} />);
    expect(root.textContent).toBe('');
  });

  it('keeps the bank answer waiting, and says why, when the status failed to load', async () => {
    get.mockRejectedValue(new Error('down'));
    await mount(
      <>
        <BankNotices />
        <BankLinkCard account={checking} />
      </>,
      '/?banque=plusieurs',
    );
    expect(root.querySelectorAll('[role="alert"]')).toHaveLength(2);
    expect(root.textContent).toContain(text('bankSync.outcomeUnread'));
    expect(search).toBe('?banque=plusieurs');

    get.mockResolvedValue({
      enabled: true,
      accounts: [
        {
          id: 'acc',
          linked: false,
          bank: BANK,
          validUntil: null,
          choices: [{ uid: 'u-1', name: 'Joint' }],
        },
      ],
    });
    await act(async () => button(text('loadError.retry'))!.click());
    await settle();
    expect(root.textContent).toContain(text('bankSync.outcome.plusieurs'));
  });
});
