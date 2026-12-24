import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { reloadModuleGraph } from '../../test/modules';

installLocalStorage();

const { get, post } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');

afterEach(async () => {
  cleanup();
  post.mockReset();
  vi.unstubAllEnvs();
  await reloadModuleGraph();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  });

/** The demonstration shows a linked bank and asks none of them anything. */
describe('the syncs tab in the static demonstration', () => {
  it('fakes a read, and answers the bank page with a note instead of opening it', async () => {
    vi.stubEnv('VITE_STATIC_DEMO', '1');
    await reloadModuleGraph();
    const [{ QueryClient, QueryClientProvider }, { MemoryRouter }, { default: i18n }] =
      await Promise.all([
        import('@tanstack/react-query'),
        import('react-router'),
        import('../../i18n'),
      ]);
    const { SyncsTab } = await import('./SyncsTab');
    stubSession(() => ({ user: { username: 'demo', isDemo: true } }));
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    get.mockImplementation(async (path: string) =>
      path === '/accounts'
        ? [{ id: 'c', name: 'Compte courant', type: 'checking', valueEur: '10.00' }]
        : path === '/bank-sync'
          ? {
              enabled: true,
              accounts: [
                {
                  id: 'c',
                  linked: true,
                  bank: { name: 'Banque du Toucan', country: 'FR' },
                  validUntil: day(140),
                  choices: [],
                  lastRead: day(-0.1),
                  nextRead: day(0.2),
                  readsLeftToday: 2,
                  imported: 4,
                  failure: null,
                  reconnect: false,
                  gap: null,
                },
              ],
            }
          : path === '/credentials'
            ? [{ provider: 'enablebanking', label: 'x', configured: true, readable: true }]
            : [],
    );
    const root = render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <SyncsTab />
        </QueryClientProvider>
      </MemoryRouter>,
    ).container;
    await settle();
    const t = (key: string, v: Record<string, unknown> = {}) => i18n.t(key, v);
    const byLabel = (label: string) =>
      root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

    await act(async () =>
      fireEvent.click(byLabel(t('syncs.syncNamed', { name: 'Compte courant' }))),
    );
    await settle();
    expect(root.textContent).toContain(t('bankSync.syncedNone'));

    await act(async () =>
      fireEvent.click(byLabel(t('syncs.renewAt', { bank: 'Banque du Toucan' }))),
    );
    expect(root.textContent).toContain(t('syncs.demoOnly'));
    expect(post).not.toHaveBeenCalled();
  });
});
