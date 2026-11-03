import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { reloadModuleGraph } from '../../test/modules';

installLocalStorage();

const { get, del } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');

afterEach(async () => {
  cleanup();
  del.mockReset();
  vi.unstubAllEnvs();
  await reloadModuleGraph();
});

const row = (id: string) => document.querySelector(`[data-action="${id}"]`) as HTMLElement;

/** In the tab's own database a reset harms nobody, so three rows open; the account stays veiled. */
describe('the danger zone in the static demonstration', () => {
  it('opens the three resets, asks the visitor for no password, and keeps the account veiled', async () => {
    // The flag is read once at import, so the card is loaded after it is set.
    vi.stubEnv('VITE_STATIC_DEMO', '1');
    await reloadModuleGraph();
    const [{ QueryClient, QueryClientProvider }, { MemoryRouter }, { default: i18n }] =
      await Promise.all([
        import('@tanstack/react-query'),
        import('react-router'),
        import('../../i18n'),
      ]);
    const { DangerZoneCard } = await import('./DangerZone');
    const t = (key: string) => i18n.t(`settings:${key}`);
    stubSession(() => ({
      user: { username: 'demo', isDemo: true },
      logout: vi.fn(),
      refresh: vi.fn(),
    }));
    get.mockResolvedValue({ tiers: [], reachedTier: 0, done: 0, total: 0, pct: 0, unseen: [] });
    del.mockResolvedValue({ deleted: { accounts: 2 } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <DangerZoneCard />
        </QueryClientProvider>
      </MemoryRouter>,
    );

    for (const id of ['achievements', 'course', 'financial'])
      expect(within(row(id)).getByRole('button').closest('[inert]')).toBeNull();
    expect(
      within(row('account')).getByText(t('danger.list.account.action')).closest('[inert]'),
    ).not.toBeNull();
    expect(screen.getAllByText(i18n.t('demoLock.note'))).toHaveLength(1);

    fireEvent.click(within(row('financial')).getByRole('button'));
    expect(screen.queryByLabelText(t('danger.passwordLabel'))).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', { name: t('danger.list.financial.confirmAction') }),
    );
    await waitFor(() => expect(del).toHaveBeenCalledWith('/data/financial', { password: 'demo' }));
  });
});
