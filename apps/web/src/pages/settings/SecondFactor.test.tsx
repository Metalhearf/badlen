import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

/**
 * The second factor in front of the two irreversible cards, from the reader's side.
 *
 * What the server does with a wrong code is settled in the API's own file, where an
 * in-memory database can be counted before and after. What is settled here is the half
 * that file cannot see: that an account without 2FA is asked for nothing and meets the
 * password it always met, that an account with 2FA cannot submit until a code is typed,
 * and that what is typed actually reaches the request rather than sitting in the box.
 *
 * The recovery path is checked for the same reason it exists: a reader whose phone is
 * gone must still be able to erase their own data, and a switch that renders a field
 * nobody's input reaches would look exactly like one that works.
 */

const get = vi.fn();
const del = vi.fn();

vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/api')>()),
  api: {
    get: (path: string) => get(path),
    del: (path: string, body: unknown) => del(path, body),
  },
}));

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { username: 'ada', isDemo: false },
    logout: vi.fn(),
    refresh: vi.fn(),
  }),
}));

const { DangerZoneCard, FinancialWipeCard } = await import('./AccountTab');

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(`settings:${key}`, opts ?? {});

/**
 * Mount one card with a given 2FA state. The deletion policy always allows, so the only
 * thing under test is the code.
 */
async function mount(which: 'wipe' | 'delete', twoFactor: boolean) {
  get.mockImplementation((path: string) =>
    path.startsWith('/auth/2fa/status')
      ? Promise.resolve({ enabled: twoFactor, recoveryCodesLeft: twoFactor ? 10 : 0 })
      : Promise.resolve({ allowed: true, lastRealUser: false }),
  );
  del.mockResolvedValue({ deleted: {} });
  await act(async () => {
    render(
      <MemoryRouter>
        <QueryClientProvider
          client={
            new QueryClient({
              defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
            })
          }
        >
          {which === 'wipe' ? <FinancialWipeCard /> : <DangerZoneCard />}
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
  // Both cards ask the server before deciding what to offer; let those answers land.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    screen
      .getByRole('button', { name: t(which === 'wipe' ? 'wipe.action' : 'danger.delete') })
      .click();
  });
}

/** Fill a labelled field the way a person would. */
function type(label: string, value: string) {
  const field = screen.getByLabelText(label) as HTMLInputElement;
  fireEvent.change(field, { target: { value } });
}

/** The confirm button of whichever dialog is open. */
const confirm = (which: 'wipe' | 'delete') =>
  screen.getByRole('button', {
    name: t(which === 'wipe' ? 'wipe.confirmAction' : 'danger.confirmDelete'),
  }) as HTMLButtonElement;

afterEach(() => {
  cleanup();
  get.mockReset();
  del.mockReset();
});

describe.each([
  { which: 'wipe' as const, route: '/data/financial' },
  { which: 'delete' as const, route: '/auth/me' },
])('$route, the second factor in the confirmation', ({ which, route }) => {
  it('asks for nothing and sends nothing extra when the reader has no 2FA', async () => {
    await mount(which, false);
    expect(screen.queryByLabelText(t('secondFactor.codeLabel'))).toBeNull();
    expect(screen.queryByText(t('secondFactor.why'))).toBeNull();

    type(t('danger.passwordLabel'), 'correct horse battery');
    if (which === 'delete') type(t('danger.confirmLabel', { username: 'ada' }), 'ada');
    await act(async () => confirm(which).click());

    // The body is what it was before this feature: the password, and nothing beside it.
    expect(del).toHaveBeenCalledWith(route, { password: 'correct horse battery' });
  });

  it('refuses to submit until a code is typed, then sends it', async () => {
    await mount(which, true);
    expect(screen.getByText(t('secondFactor.why'))).toBeTruthy();

    type(t('danger.passwordLabel'), 'correct horse battery');
    if (which === 'delete') type(t('danger.confirmLabel', { username: 'ada' }), 'ada');
    // Password right, code missing: the button is still shut. A request sent here would
    // be refused by the server anyway, but a reader should not have to learn that.
    expect(confirm(which).disabled).toBe(true);

    type(t('secondFactor.codeLabel'), '123456');
    expect(confirm(which).disabled).toBe(false);
    await act(async () => confirm(which).click());
    expect(del).toHaveBeenCalledWith(route, {
      password: 'correct horse battery',
      code: '123456',
    });
  });

  it('takes a recovery code instead, trimmed, for a reader without their phone', async () => {
    await mount(which, true);
    type(t('danger.passwordLabel'), 'correct horse battery');
    if (which === 'delete') type(t('danger.confirmLabel', { username: 'ada' }), 'ada');

    await act(async () => {
      screen.getByRole('button', { name: t('secondFactor.useRecovery') }).click();
    });
    expect(screen.queryByLabelText(t('secondFactor.codeLabel'))).toBeNull();

    type(t('secondFactor.recoveryLabel'), '  abcd-2345 ');
    await act(async () => confirm(which).click());
    expect(del).toHaveBeenCalledWith(route, {
      password: 'correct horse battery',
      recoveryCode: 'abcd-2345',
    });
  });

  it('keeps a pasted code whole when it arrives with a space in the middle', async () => {
    await mount(which, true);
    // The shared CodeField owns this: strip before slice, so "123 456" is not truncated
    // to five digits on the way in. It cost a round trip to get right once.
    type(t('secondFactor.codeLabel'), '123 456');
    expect((screen.getByLabelText(t('secondFactor.codeLabel')) as HTMLInputElement).value).toBe(
      '123456',
    );
  });
});
