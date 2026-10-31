import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';
import { reloadModuleGraph } from '../test/modules';

// The sidebar's three icon links to the site, the documentation and the source exist in the static demo only.

installLocalStorage();

const { get } = await import('../test/doubles/api');
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));

beforeEach(async () => {
  await i18n.changeLanguage('en');
  get.mockImplementation((path: string) =>
    Promise.resolve(path.startsWith('/achievements') ? achievementsFixture([]) : {}),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

async function mount(demo: boolean, collapsed = false) {
  if (demo) vi.stubEnv('VITE_STATIC_DEMO', '1');
  localStorage.setItem('badlen-sidebar', collapsed ? 'collapsed' : 'expanded');
  installMatchMedia(false);
  await reloadModuleGraph();
  const { AppLayout } = await import('./AppLayout');
  const { ThemeProvider } = await import('../theme/ThemeProvider');
  const { PrivacyProvider } = await import('../lib/privacy');
  const { queryClient } = await import('../lib/queryClient');
  let container!: HTMLElement;
  await act(async () => {
    ({ container } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <ThemeProvider>
            <PrivacyProvider>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<p>page</p>} />
                </Route>
              </Routes>
            </PrivacyProvider>
          </ThemeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    ));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return container;
}

const offsite = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLAnchorElement>('aside.group a[target="_blank"]')].map((a) => [
    a.getAttribute('href'),
    a.getAttribute('rel'),
  ]);

describe('sidebar links out of the demo', () => {
  it('lists the site, the documentation and the source in the static demo', async () => {
    const c = await mount(true);
    expect(offsite(c)).toEqual([
      ['https://badlen.fr', 'noopener'],
      ['https://docs.badlen.fr', 'noopener'],
      ['https://github.com/Metalhearf/badlen', 'noopener'],
    ]);
  });

  it.each([false, true])('names each icon, folded %s', async (folded) => {
    const c = await mount(true, folded);
    const names = [...c.querySelectorAll('aside.group a[target="_blank"]')].map((a) =>
      a.getAttribute('aria-label'),
    );
    expect(names).toEqual(['badlen.fr', 'Documentation', 'Source code (GitHub)']);
  });

  it('draws nothing of the kind on a self-hosted instance', async () => {
    const c = await mount(false);
    expect(offsite(c)).toEqual([]);
  });
});
