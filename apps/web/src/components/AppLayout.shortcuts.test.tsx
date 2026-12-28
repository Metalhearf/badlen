import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';
import { reloadModuleGraph } from '../test/modules';

/**
 * Audit finding: nothing in the frame added data, and Settings and Progression were
 * reachable only through two icons of the bar, none of which said where the reader stood.
 * Widths are not read here: jsdom applies no stylesheet, so what `md` hides is all in the
 * document, and each region is found by its own landmark.
 */

installLocalStorage();

const { get } = await import('../test/doubles/api');
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({
  user: { id: 'u1', username: 'lecteur', email: 'l@exemple.fr', isDemo: false, role: 'user' },
  logout: () => {},
}));

beforeEach(() => {
  get.mockImplementation((path: string) =>
    path.startsWith('/achievements')
      ? Promise.resolve(achievementsFixture([]))
      : Promise.resolve({}),
  );
});

async function mount(at: string) {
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
        <MemoryRouter initialEntries={[at]}>
          <ThemeProvider>
            <PrivacyProvider>
              <Routes>
                <Route element={<AppLayout />}>
                  <Route path="*" element={<p>page</p>} />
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
  return {
    bar: within(container.querySelector('header')!),
    sidebar: within(container.querySelector('aside.group')!),
    drawer: within(container.querySelector('dialog')!),
  };
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('the shortcuts of the frame', () => {
  it('offers Ajouter in the top bar, the sidebar and the drawer', async () => {
    const { bar, sidebar, drawer } = await mount('/');
    for (const place of [bar, sidebar, drawer]) {
      expect(place.getByRole('link', { name: 'Ajouter', hidden: true }).getAttribute('href')).toBe(
        '/ajouter',
      );
    }
  });

  it('lists Progression and Réglages in the drawer, which the sidebar leaves to the bar', async () => {
    const { drawer, sidebar } = await mount('/');
    expect(
      drawer.getByRole('link', { name: 'Progression', hidden: true }).getAttribute('href'),
    ).toBe('/progression');
    expect(drawer.getByRole('link', { name: 'Réglages', hidden: true }).getAttribute('href')).toBe(
      '/reglages',
    );
    expect(sidebar.queryByRole('link', { name: 'Progression', hidden: true })).toBeNull();
  });
});

describe('the current place', () => {
  it('marks Ajouter on the add pages', async () => {
    const { bar, sidebar } = await mount('/ajouter/compte');
    expect(sidebar.getByRole('link', { name: 'Ajouter' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(bar.getByRole('link', { name: 'Ajouter' }).getAttribute('aria-current')).toBe('page');
  });

  it('marks the progress ring on Progression', async () => {
    const { bar } = await mount('/progression');
    const ring = bar.getByRole('button', { name: /^Progression, / });
    expect(ring.getAttribute('aria-current')).toBe('page');
  });

  it('marks the account menu on a Settings tab, and its row once opened', async () => {
    const { bar } = await mount('/reglages/securite');
    const account = bar.getByRole('button', { name: 'lecteur' });
    expect(account.getAttribute('aria-current')).toBe('page');
    await act(async () => {
      fireEvent.click(account);
    });
    expect(bar.getByRole('link', { name: 'Réglages' }).getAttribute('aria-current')).toBe('page');
  });

  it('marks nothing elsewhere', async () => {
    const { bar, sidebar } = await mount('/budget');
    expect(sidebar.getByRole('link', { name: 'Ajouter' }).getAttribute('aria-current')).toBeNull();
    expect(bar.getByRole('button', { name: 'lecteur' }).getAttribute('aria-current')).toBeNull();
  });
});
