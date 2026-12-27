import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const { get, put } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({ user: { id: 'u-admin', username: 'ada', role: 'admin' } }));
const { AdminTab } = await import('./AdminTab');

const USERS = [
  {
    id: 'u-bob',
    username: 'bob',
    email: 'bob@example.com',
    firstName: null,
    lastName: null,
    role: 'user',
    isDemo: false,
    totpEnabled: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastSeenAt: null,
    sessions: 0,
    apiKeys: 0,
    accounts: 0,
    transactions: 0,
  },
];

const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

/**
 * The one gesture of this page destroys a user and everything they own, and it used to
 * ask through a panel that was not a dialog at all: focus stayed on the bin behind the
 * backdrop, `Tab` walked into the table under it, and `Escape` did nothing. The hook is
 * what every other modal of the product is wired to, and what this checks is that this
 * one really hands it something to call.
 */
describe('the confirmation that deletes a user', () => {
  let root: HTMLElement;

  beforeEach(async () => {
    get.mockReset();
    get.mockImplementation((path: string) =>
      path === '/admin/users'
        ? Promise.resolve(USERS)
        : path === '/admin/quotes'
          ? Promise.resolve([])
          : Promise.resolve({
              registrationEnabled: true,
              smtp: {
                source: null,
                settings: null,
                passwordSet: false,
                passwordReadable: false,
              },
            }),
    );
    await act(() => i18n.changeLanguage('fr'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root = render(
      <QueryClientProvider client={qc}>
        <AdminTab />
      </QueryClientProvider>,
    ).container;
    await settle();
  });

  const openIt = async () => {
    const bin = root.querySelector<HTMLElement>(
      `tbody button[aria-label="${i18n.t('settings:admin.deleteUser')}"]`,
    )!;
    bin.focus();
    await act(async () => bin.click());
    return bin;
  };

  it('is a modal dialog, named by its own heading, and takes the focus', async () => {
    await openIt();

    const dialog = document.querySelector('dialog[open]')!;
    const heading = dialog.querySelector('h2')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(heading.textContent).toBe(i18n.t('settings:admin.deleteTitle'));
    expect(document.activeElement).toBe(dialog);
  });

  it('closes on Escape and hands the focus back to the bin that opened it', async () => {
    const bin = await openIt();

    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    });

    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(document.activeElement).toBe(bin);
  });
});

describe('naming an administrator', () => {
  it('asks under the role of the row, then writes the role', async () => {
    get.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/admin/users'
          ? USERS
          : path === '/admin/quotes'
            ? []
            : { smtp: { source: null, settings: null } },
      ),
    );
    await act(() => i18n.changeLanguage('fr'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const root = render(
      <QueryClientProvider client={qc}>
        <AdminTab />
      </QueryClientProvider>,
    ).container;
    await settle();

    const name = root.querySelector<HTMLElement>(
      `tbody button[aria-label="${i18n.t('settings:admin.makeAdminOf', { username: 'bob' })}"]`,
    )!;
    expect(name.closest('td')!.textContent).toContain(i18n.t('settings:admin.user'));
    await act(async () => name.click());

    const dialog = document.querySelector('dialog[open]')!;
    expect(dialog.textContent).toContain('bob');
    const confirm = [...dialog.querySelectorAll('button')].at(-1)!;
    // Security audit of 26 December 2026, low finding: a session alone must not name one.
    await act(async () => confirm.click());
    expect(put).not.toHaveBeenCalled();

    const password = dialog.querySelector<HTMLInputElement>('input[type="password"]')!;
    await act(async () => {
      fireEvent.change(password, { target: { value: 'correct horse battery' } });
    });
    await act(async () => confirm.click());
    expect(put).toHaveBeenCalledWith('/admin/users/u-bob/role', {
      role: 'admin',
      password: 'correct horse battery',
    });
  });
});
