import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { installLocalStorage } from '../../test/localStorage';
import { installMatchMedia } from '../../test/matchMedia';
import { reachable } from '../../test/inert';
import { reloadModuleGraph } from '../../test/modules';

installLocalStorage();
installMatchMedia();

const { patch } = await import('../../test/doubles/api');
const { stubSession } = await import('../../test/doubles/auth');
stubSession(() => ({
  user: { username: 'ada', email: 'ada@exemple.fr', isDemo: true },
  refresh: () => {},
}));

beforeEach(async () => {
  await i18n.changeLanguage('en');
  patch.mockResolvedValue({ email: 'ada@exemple.fr', pendingEmail: null });
});
afterEach(async () => {
  cleanup();
  vi.unstubAllEnvs();
  // isolate: false hands the next file this graph, read with the flag on.
  await reloadModuleGraph();
});

describe('the profile card on the static demonstration', () => {
  it('opens the avatar and its save, keeps the identity fields veiled', async () => {
    vi.stubEnv('VITE_STATIC_DEMO', '1');
    await reloadModuleGraph();
    const { ProfileCard } = await import('./ProfileCard');
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <ProfileCard />
      </QueryClientProvider>,
    );
    const username = screen.getByLabelText(i18n.t('settings:profile.username'));
    expect(reachable(container)).not.toContain(username);
    expect(screen.getAllByText(i18n.t('demoLock.note'))).toHaveLength(1);

    await act(async () => {
      screen.getByRole('radio', { name: i18n.t('settings:profile.avatar.colors.gold') }).click();
    });
    await act(async () => {
      screen.getByRole('button', { name: i18n.t('settings:profile.save') }).click();
    });
    expect(patch).toHaveBeenCalledWith(
      '/auth/me',
      expect.objectContaining({ avatarIcon: null, avatarColor: 'gold' }),
    );
  });
});
