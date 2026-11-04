import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import type { AccountRow } from '../../lib/accounts';

installLocalStorage();

const { get, post, del } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'bill', isDemo: false } }));
const { SyncOverview } = await import('./SyncOverview');

const BANK = { name: 'Banque Fictive', country: 'FR' };
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const UNTIL = day(30.5);
const link = (id: string, over: object = {}) => ({
  id,
  linked: true,
  bank: BANK,
  validUntil: UNTIL,
  choices: [],
  lastRead: day(-0.1),
  nextRead: day(0.2),
  failure: null,
  reconnect: false,
  gap: null,
  ...over,
});
const row = (id: string, over: Partial<AccountRow> = {}) =>
  ({ id, name: `Compte ${id}`, type: 'checking', archived: false, ...over }) as AccountRow;
const KEY = [{ provider: 'enablebanking', readable: true }];

const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });
const text = (key: string, values?: Record<string, unknown>) => i18n.t(key, values);
let root: HTMLElement;
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

async function mount(accounts: AccountRow[], bank: object | undefined, creds: unknown = KEY) {
  get.mockImplementation(async (path: string) =>
    path === '/credentials' ? creds : path.startsWith('/bank-sync/banks') ? ['Banque Fictive'] : [],
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SyncOverview accounts={accounts} bank={bank as never} />
      </MemoryRouter>
    </QueryClientProvider>,
  ).container;
  await settle();
}

describe('the syncs screen', () => {
  const assign = vi.fn();
  beforeEach(async () => {
    get.mockReset();
    post.mockReset();
    del.mockReset();
    assign.mockReset();
    vi.stubGlobal('location', { ...window.location, assign });
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('groups the accounts of one authorisation under their bank, with its end and each read', async () => {
    await mount([row('a'), row('b')], { enabled: true, accounts: [link('a'), link('b')] });
    expect(root.querySelectorAll('h3')).toHaveLength(1);
    expect(root.textContent).toContain(text('syncs.daysLeft', { count: 31 }));
    expect(root.querySelectorAll('li')).toHaveLength(2);
    expect(root.textContent).toContain(text('syncs.state.ok'));
    expect(root.textContent).toContain(text('syncs.nextRead', { date: '' }));
    expect(root.querySelector('a[href="/courant/compte/a"]')).not.toBeNull();
  });

  it('says why the last read failed, and which state wins', async () => {
    const failure = { at: day(-0.05), reason: 'busy' };
    await mount([row('a')], { enabled: true, accounts: [link('a', { failure })] });
    expect(root.textContent).toContain(text('syncs.state.failed'));
    expect(root.textContent).toContain(text('syncs.failure.busy'));
    cleanup();

    const gap = { bank: '10.00', difference: '-5.00', since: day(-0.1), lasting: false };
    await mount([row('a')], { enabled: true, accounts: [link('a', { gap })] });
    expect(root.textContent).toContain(text('syncs.state.waiting'));
    cleanup();

    await mount([row('a')], { enabled: true, accounts: [link('a', { validUntil: day(-1) })] });
    expect(root.textContent).toContain(text('syncs.state.ended'));
    expect(button(text('bankSync.sync'))).toBeUndefined();
    expect(button(text('bankSync.reconnect'))).toBeDefined();
    cleanup();

    // Withdrawn early, the end date still ahead is no longer a number of days left.
    await mount([row('a')], { enabled: true, accounts: [link('a', { reconnect: true })] });
    expect(root.textContent).toContain(text('syncs.consentWithdrawn'));
    expect(root.textContent).not.toContain('jours restants');
  });

  it('reads an account now, renews at the same bank, and disconnects after asking', async () => {
    await mount([row('a')], { enabled: true, accounts: [link('a')] });
    post.mockResolvedValue({ imported: 2 });
    await act(async () => fireEvent.click(button(text('bankSync.sync'))!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/a/sync');
    expect(root.textContent).toContain(text('bankSync.synced', { count: 2 }));

    post.mockResolvedValue({ url: 'https://bank.test/authorize' });
    await act(async () => fireEvent.click(button(text('syncs.renew'))!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/a/auth', BANK);
    expect(assign).toHaveBeenCalledWith('https://bank.test/authorize');

    await act(async () => fireEvent.click(button(text('syncs.disconnect'))!));
    expect(del).not.toHaveBeenCalled();
    const dialog = document.querySelector('[role="dialog"]')!;
    await act(async () =>
      fireEvent.click(
        [...dialog.querySelectorAll('button')].find(
          (b) => b.textContent === text('syncs.disconnect'),
        )!,
      ),
    );
    await settle();
    expect(del).toHaveBeenCalledWith('/bank-sync/a');
  });

  it('sends to the key first, then connects the current account picked at its bank', async () => {
    await mount([row('a')], { enabled: true, accounts: [] }, []);
    expect(root.querySelector('a[href="/reglages/acces"]')).not.toBeNull();
    expect(button(text('syncs.connect'))).toBeUndefined();
    cleanup();

    await mount([row('a'), row('pea', { type: 'pea' })], { enabled: true, accounts: [] });
    expect(root.textContent).toContain(text('syncs.noLink'));
    await act(async () => fireEvent.click(button(text('syncs.connect'))!));
    await settle();
    expect(root.textContent).toContain('Compte a');
    post.mockResolvedValue({ url: 'https://bank.test/authorize' });
    await act(async () => fireEvent.click(button('Banque Fictive')!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/a/auth', BANK);
  });

  it('lists the wallets read off a chain, read on demand, and leaves out the bank while it is off', async () => {
    await mount(
      [
        row('w', { type: 'crypto_wallet', chain: 'BTC', priceAsOf: '2026-11-03' }),
        row('m', { type: 'crypto_wallet', chain: null }),
      ],
      { enabled: false, accounts: [] },
    );
    expect(root.textContent).not.toContain(text('syncs.banks'));
    expect(root.querySelectorAll('li')).toHaveLength(1);
    expect(root.textContent).toContain('Bitcoin');
    expect(root.textContent).toContain(text('syncs.state.onDemand'));
    await act(async () => fireEvent.click(button(text('bankSync.sync'))!));
    await settle();
    expect(post).toHaveBeenCalledWith('/accounts/w/sync');
  });
});
