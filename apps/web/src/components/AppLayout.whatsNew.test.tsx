import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';
import { reloadModuleGraph } from '../test/modules';
import { APP_VERSION } from '../lib/version';
import fr from '../i18n/locales/fr/whatsNew.json';

/**
 * The What's new card at the foot of the menu: the captain's ask was a place for the latest
 * changes in the left navigation, written for the reader, that stays out of the way once read.
 * The seen state follows the account, so it is held in the `whatsNewSeen` preference.
 */

installLocalStorage();

const { get, patch } = await import('../test/doubles/api');
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));

const [VERSION, entry] = Object.entries(fr.releases)[0]!;
const SEEN_CACHE = 'badlen:pref:whatsNewSeen';

async function mount(narrow = false) {
  installMatchMedia(narrow);
  await reloadModuleGraph();
  const { AppLayout } = await import('./AppLayout');
  const { AboutCard } = await import('../pages/settings/AboutTab');
  const { ThemeProvider } = await import('../theme/ThemeProvider');
  const { PrivacyProvider } = await import('../lib/privacy');
  const { queryClient } = await import('../lib/queryClient');
  await act(async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <ThemeProvider>
            <PrivacyProvider>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<AboutCard />} />
                </Route>
              </Routes>
            </PrivacyProvider>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  // The bundle is fetched after the first paint.
  const { default: live } = await import('../i18n');
  await vi.waitFor(() => expect(live.hasResourceBundle('fr', 'whatsNew')).toBe(true));
  await act(async () => {});
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  localStorage.clear();
  get.mockImplementation((path: string) =>
    Promise.resolve(path.startsWith('/achievements') ? achievementsFixture([]) : {}),
  );
  patch.mockImplementation(() => Promise.resolve({ ok: true }));
});

afterEach(cleanup);

describe('the What’s new card', () => {
  it('shows the newest entry to an account that has not seen it', async () => {
    await mount();

    const card = screen.getByRole('region', { name: 'Nouveautés' });
    expect(card.textContent).toContain(entry.summary);
    expect(card.textContent).toContain(`Version ${VERSION}`);
  });

  it('writes the version to the account and lists every entry when the dialog opens', async () => {
    await mount();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Voir le détail' }));
    });

    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { whatsNewSeen: VERSION });
    const dialog = screen.getByRole('dialog', { name: 'Nouveautés de Badlen' });
    expect(dialog.textContent).toContain(entry.highlights['1']);
    expect(
      dialog.querySelector<HTMLAnchorElement>(
        'a[href="https://github.com/Metalhearf/badlen/releases"]',
      ),
    ).not.toBeNull();
  });

  it('hides until the next version when it is closed', async () => {
    await mount();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Masquer jusqu'à la prochaine version" }));
    });

    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { whatsNewSeen: VERSION });
    expect(screen.queryByRole('region', { name: 'Nouveautés' })).toBeNull();
  });

  it('can be brought back from About, beside the version, after it was closed', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Masquer jusqu'à la prochaine version" }));
    });
    expect(screen.queryByRole('region', { name: 'Nouveautés' })).toBeNull();

    const button = screen.getByRole('button', { name: 'Voir les nouveautés' });
    expect(button.parentElement?.textContent).toContain(APP_VERSION);
    await act(async () => {
      fireEvent.click(button);
    });

    const dialog = screen.getByRole('dialog', { name: 'Nouveautés de Badlen' });
    expect(dialog.textContent).toContain(entry.highlights['1']);
  });

  it('stays hidden for an account that is already on the current version', async () => {
    localStorage.setItem(SEEN_CACHE, JSON.stringify(VERSION));
    await mount();

    expect(screen.queryByRole('region', { name: 'Nouveautés' })).toBeNull();
  });

  it('shows again when a newer version than the one seen is out', async () => {
    localStorage.setItem(SEEN_CACHE, JSON.stringify('0.1.0'));
    await mount();

    expect(screen.getByRole('region', { name: 'Nouveautés' })).toBeTruthy();
  });

  it('becomes an icon with a dot in the rail, opening the same dialog', async () => {
    localStorage.setItem('badlen-sidebar', 'collapsed');
    await mount(true);

    expect(screen.queryByRole('region', { name: 'Nouveautés' })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: `Nouveautés, version ${VERSION}` }));
    });

    expect(screen.getByRole('dialog', { name: 'Nouveautés de Badlen' })).toBeTruthy();
  });
});
