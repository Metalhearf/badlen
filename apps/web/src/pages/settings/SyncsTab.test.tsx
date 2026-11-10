import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import type { AccountRow } from '../../lib/accounts';

installLocalStorage();

const { get, post, put, del } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { username: 'bill', isDemo: false } }));
const { SyncsTab } = await import('./SyncsTab');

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
  readsLeftToday: 2,
  imported: 3,
  failure: null,
  reconnect: false,
  gap: null,
  ...over,
});
const row = (id: string, over: Partial<AccountRow> = {}) =>
  ({
    id,
    name: `Compte ${id}`,
    type: 'checking',
    archived: false,
    valueEur: '100.00',
    pricedHoldings: 0,
    unpricedHoldings: 0,
    ...over,
  }) as AccountRow;
const cred = (provider: string, over: object = {}) => ({
  provider,
  label: provider === 'enablebanking' ? 'app-id-0001' : null,
  hint: provider === 'moralis' ? '3456' : null,
  configured: true,
  readable: true,
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...over,
});
const KEYS = [cred('enablebanking')];

const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });
const text = (key: string, values?: Record<string, unknown>) => i18n.t(key, values);
const label = (key: string) => i18n.t(`settings:${key}`);
let root: HTMLElement;
const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
const says = (s: string) => root.textContent?.includes(s) ?? false;

let creds: unknown[] = KEYS;
async function mount(accounts: AccountRow[], bank: object) {
  get.mockImplementation(async (path: string) =>
    path === '/accounts'
      ? accounts
      : path === '/bank-sync'
        ? bank instanceof Error
          ? Promise.reject(bank)
          : bank
        : path === '/credentials'
          ? creds
          : path.startsWith('/bank-sync/banks')
            ? ['Banque Fictive']
            : [],
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SyncsTab />
      </MemoryRouter>
    </QueryClientProvider>,
  ).container;
  await settle();
}

describe('the syncs tab', () => {
  const assign = vi.fn();
  beforeEach(async () => {
    creds = KEYS;
    get.mockReset();
    post.mockReset();
    put.mockReset();
    del.mockReset();
    assign.mockReset();
    vi.stubGlobal('location', { ...window.location, assign });
    await act(() => i18n.changeLanguage('fr'));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('groups the accounts of one authorisation under their bank, with what each read did', async () => {
    await mount([row('a'), row('b')], { enabled: true, accounts: [link('a'), link('b')] });
    expect(root.querySelectorAll('h3')).toHaveLength(1);
    expect(says(text('syncs.daysLeft', { count: 31 }))).toBe(true);
    expect(root.querySelectorAll('li')).toHaveLength(2);
    expect(says(text('syncs.state.ok'))).toBe(true);
    expect(says(text('syncs.importedCount', { count: 3 }))).toBe(true);
    expect(says(text('syncs.readsLeftCount', { count: 2 }))).toBe(true);
    expect(root.querySelector('a[href="/courant/compte/a"]')).not.toBeNull();
  });

  it('leaves out an archived account, as it does an archived wallet', async () => {
    await mount([row('a'), row('b', { archived: true })], {
      enabled: true,
      accounts: [link('a'), link('b')],
    });
    expect(root.querySelectorAll('li')).toHaveLength(1);
    expect(root.querySelector('a[href="/courant/compte/b"]')).toBeNull();
  });

  it('says why the last read failed, and which state wins', async () => {
    const failure = { at: day(-0.05), reason: 'busy' };
    await mount([row('a')], { enabled: true, accounts: [link('a', { failure })] });
    expect(says(text('syncs.state.failed'))).toBe(true);
    expect(says(text('syncs.failure.busy'))).toBe(true);
    cleanup();

    const gap = { bank: '10.00', difference: '-5.00', since: day(-0.1), lasting: false };
    await mount([row('a')], { enabled: true, accounts: [link('a', { gap })] });
    expect(says(text('syncs.state.waiting'))).toBe(true);
    cleanup();

    // Ended: reconnecting is the one action left, so it is said in words.
    await mount([row('a')], { enabled: true, accounts: [link('a', { validUntil: day(-1) })] });
    expect(says(text('syncs.state.ended'))).toBe(true);
    expect(button(text('syncs.syncNamed', { name: 'Compte a' }))).toBeUndefined();
    expect(button(text('bankSync.reconnect'))).toBeDefined();
    cleanup();

    await mount([row('a')], { enabled: true, accounts: [link('a', { historyOwed: true })] });
    expect(says(text('syncs.historyOwed'))).toBe(true);
    cleanup();

    // Withdrawn early, the end date still ahead is no longer a number of days left.
    await mount([row('a')], { enabled: true, accounts: [link('a', { reconnect: true })] });
    expect(says(text('syncs.consentWithdrawn'))).toBe(true);
    expect(says('jours restants')).toBe(false);
  });

  it('reads an account now, renews at the same bank, and disconnects after asking, all by named icons', async () => {
    await mount([row('a')], { enabled: true, accounts: [link('a')] });
    const sync = button(text('syncs.syncNamed', { name: 'Compte a' }))!;
    expect(sync.title).toBe(text('bankSync.sync'));
    post.mockResolvedValue({ imported: 2 });
    await act(async () => fireEvent.click(sync));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/a/sync');
    expect(says(text('bankSync.synced', { count: 2 }))).toBe(true);

    post.mockResolvedValue({ url: 'https://bank.test/authorize' });
    await act(async () => fireEvent.click(button(text('syncs.renewAt', { bank: BANK.name }))!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/a/auth', BANK);
    expect(assign).toHaveBeenCalledWith('https://bank.test/authorize');

    await act(async () =>
      fireEvent.click(button(text('syncs.disconnectNamed', { name: 'Compte a' }))!),
    );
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

  it('asks for the bank key first, then connects the current account picked at its bank', async () => {
    creds = [];
    await mount([row('a')], { enabled: true, accounts: [] });
    expect(says(label('providers.enablebanking.name'))).toBe(true);
    expect(button(text('syncs.connect'))).toBeUndefined();
    cleanup();

    creds = KEYS;
    await mount([row('a'), row('pea', { type: 'pea' })], { enabled: true, accounts: [] });
    expect(says(text('syncs.noLink'))).toBe(true);
    await act(async () => fireEvent.click(button(text('syncs.connect'))!));
    await settle();
    post.mockResolvedValue({ url: 'https://bank.test/authorize' });
    await act(async () => fireEvent.click(button('Banque Fictive')!));
    await settle();
    expect(post).toHaveBeenCalledWith('/bank-sync/a/auth', BANK);
  });

  it('takes the bank key as a file beside its application, and keeps no form once saved', async () => {
    creds = [];
    put.mockImplementation(async () => {
      creds = KEYS;
      return {};
    });
    await mount([row('a')], { enabled: true, accounts: [] });
    const set = (el: Element, value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await set(root.querySelector('#cred-enablebanking-app')!, 'app-id-0001');
    const file = root.querySelector<HTMLInputElement>('input[type=file]')!;
    const pick = async (body: string, name: string) => {
      Object.defineProperty(file, 'files', { value: [new File([body], name)], configurable: true });
      await act(async () => file.dispatchEvent(new Event('change', { bubbles: true })));
      await settle();
    };

    await pick('not a key', 'notes.pem');
    expect(says(label('credential.pemNotKey'))).toBe(true);
    await act(async () => fireEvent.submit(file.closest('form')!));
    expect(put).not.toHaveBeenCalled();

    await pick('-----BEGIN PRIVATE KEY-----', 'key.pem');
    expect(says(label('credential.pemReady'))).toBe(true);
    // jsdom checks `required` against its own file list, which a test cannot fill.
    await act(async () => fireEvent.submit(file.closest('form')!));
    await settle();
    expect(put).toHaveBeenCalledWith('/credentials/enablebanking', {
      value: '-----BEGIN PRIVATE KEY-----',
      label: 'app-id-0001',
    });
    expect(says(label('credential.pemStored'))).toBe(true);
    expect(says('••••')).toBe(false);
    expect(root.querySelector('input[type=file]')).toBeNull();
  });

  it('asks before deleting the Moralis key, and deletes it once confirmed', async () => {
    creds = [cred('moralis')];
    del.mockImplementation(async () => {
      creds = [];
      return {};
    });
    await mount([], { enabled: false, accounts: [] });
    await act(async () => fireEvent.click(button(label('credential.remove'))!));
    expect(del).not.toHaveBeenCalled();
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.textContent).toContain(label('providers.moralis.name'));
    expect(dialog.textContent).toContain('3456');
    await act(async () =>
      fireEvent.click(
        [...dialog.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === label('credential.remove'),
        )!,
      ),
    );
    await settle();
    expect(del).toHaveBeenCalledWith('/credentials/moralis');
    expect(says(label('credential.notConfigured'))).toBe(true);
  });

  it('lists the wallets read off a chain, read on demand, and leaves out the bank while it is off', async () => {
    await mount(
      [
        row('w', {
          type: 'crypto_wallet',
          chain: 'BTC',
          priceAsOf: '2026-11-03',
          pricedHoldings: 1,
        }),
        row('m', { type: 'crypto_wallet', chain: null }),
      ],
      { enabled: false, accounts: [] },
    );
    expect(says(text('syncs.banks'))).toBe(false);
    expect(says(label('providers.enablebanking.name'))).toBe(false);
    // The wallet typed by hand is not read, and is pointed at the tab that links an address.
    expect(root.querySelectorAll('li')).toHaveLength(2);
    expect(says(text('syncs.typedWallet', { name: 'Compte m' }))).toBe(true);
    expect(root.querySelector('a[href="/crypto/compte/m/reglages"]')?.textContent).toBe(
      text('syncs.linkAddress'),
    );
    expect(says('Bitcoin')).toBe(true);
    expect(says(text('syncs.state.onDemand'))).toBe(true);
    expect(says(text('syncs.linesCount', { count: 1 }))).toBe(true);
    await act(async () => fireEvent.click(button(text('syncs.syncNamed', { name: 'Compte w' }))!));
    await settle();
    expect(post).toHaveBeenCalledWith('/accounts/w/sync');
    cleanup();

    await mount([], { enabled: false, accounts: [] });
    expect(says(text('syncs.noWallet'))).toBe(true);
    expect(root.querySelector('a[href="/ajouter/crypto-wallet"]')).not.toBeNull();
  });

  it('says the bank status did not load instead of hiding the bank section', async () => {
    await mount([], new Error('down'));
    expect(root.querySelector('[role="alert"]')!.textContent).toContain(i18n.t('loadError.title'));
    expect(says(i18n.t('syncs.wallets'))).toBe(true);
  });
});
