import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

/**
 * The last administrator of an instance other people use is told no before
 * typing anything: asking for a password only to refuse afterwards is an insult
 * to the decision. Alone on the instance the same person is warned and let
 * through, so this file checks the warning and the refusal separately.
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
  useAuth: () => ({ user: { username: 'ada', isDemo: false }, logout: vi.fn() }),
}));

const { DangerZoneCard } = await import('./DangerZone');

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(`settings:${key}`, opts ?? {});

/** Mount the card and let the deletion query settle. */
async function mount(answer: { allowed: boolean; blockedBy?: string; lastRealUser: boolean }) {
  get.mockResolvedValue(answer);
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
          <DangerZoneCard />
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
  // The card asks the server before it decides what to offer; let that land.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => {
  cleanup();
  get.mockReset();
  del.mockReset();
});

describe('the danger zone of the last administrator', () => {
  it('explains the refusal instead of offering the button', async () => {
    await mount({ allowed: false, blockedBy: 'lastAdmin', lastRealUser: false });
    expect(screen.getByText(t('danger.lastAdminBlocked'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('danger.list.account.action') })).toBeNull();
    // No password field anywhere: the refusal is read, not discovered on submit.
    expect(screen.queryByLabelText(t('danger.passwordLabel'))).toBeNull();
  });

  it('warns, but lets the sole account of an instance go', async () => {
    await mount({ allowed: true, lastRealUser: true });
    await act(async () => {
      screen.getByRole('button', { name: t('danger.list.account.action') }).click();
    });
    expect(screen.getByText(t('danger.lastUserWarning'))).toBeTruthy();
    expect(screen.getByLabelText(t('danger.passwordLabel'))).toBeTruthy();
  });

  it('says nothing extra to someone the instance can spare', async () => {
    await mount({ allowed: true, lastRealUser: false });
    await act(async () => {
      screen.getByRole('button', { name: t('danger.list.account.action') }).click();
    });
    expect(screen.queryByText(t('danger.lastUserWarning'))).toBeNull();
    expect(screen.getByLabelText(t('danger.passwordLabel'))).toBeTruthy();
  });
});
