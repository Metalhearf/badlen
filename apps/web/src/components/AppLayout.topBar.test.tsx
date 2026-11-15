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
 * The top bar: the mark, the progress ring, the eye, the theme and the account with its menu. What a reader
 * without a mouse needs of that menu is held here, since no sweep of a page at rest opens
 * it. Widths are not: jsdom applies no stylesheet, so what `md` shows or hides is all in
 * the document.
 */

installLocalStorage();

const { get } = await import('../test/doubles/api');

beforeEach(() => {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
    return Promise.resolve({});
  });
});

let role = 'user';
let firstName: string | null = null;
const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({
  user: {
    id: 'u1',
    username: 'lecteur',
    email: 'lecteur@exemple.fr',
    firstName,
    isDemo: false,
    role,
  },
  logout: () => {},
}));

async function mount(at = '/') {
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
  // The progress ring waits on `/achievements`, and a query settles on a macrotask.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return within(container.querySelector('header')!);
}

const press = async (key: string) => {
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key });
  });
};

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  get.mockClear();
  localStorage.clear();
  role = 'user';
  firstName = null;
});

afterEach(cleanup);

describe('the controls reduced to their icon', () => {
  /**
   * A `title` would draw the browser's own tooltip, the one thing on screen the app has no
   * say over, and name nothing until the pointer rests. So the name is an `aria-label`, and
   * `IconTip` draws it on hover and on focus.
   */
  it('names each of them, and draws no native tooltip', async () => {
    const bar = await mount();

    expect(bar.getByRole('button', { name: i18n.t('menu.hideAmounts') })).toBeTruthy();
    expect(bar.getByRole('button', { name: i18n.t('menu.themeDark') })).toBeTruthy();
    expect(bar.getByRole('button', { name: 'lecteur' })).toBeTruthy();
    expect(bar.getByRole('button', { name: 'Progression, Découverte, 0\u202f%' })).toBeTruthy();
    const header = bar.getByRole('link', { name: 'Badlen' }).closest('header')!;
    expect([...header.querySelectorAll('[title]')]).toEqual([]);
  });

  it('opens the card from the keyboard alone, outside the bar', async () => {
    const bar = await mount();
    const eye = bar.getByRole('button', { name: i18n.t('menu.hideAmounts') });

    await act(async () => {
      eye.focus();
    });
    const card = document.body.querySelector('[role="tooltip"]')!;
    expect(card.textContent).toBe(i18n.t('menu.hideAmounts'));
    expect(card.getAttribute('popover')).toBe('manual');

    await act(async () => {
      eye.blur();
    });
    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('turns the eye into the way back once the amounts are masked', async () => {
    const bar = await mount();

    await act(async () => {
      fireEvent.click(bar.getByRole('button', { name: i18n.t('menu.hideAmounts') }));
    });
    expect(bar.getByRole('button', { name: i18n.t('menu.showAmounts') })).toBeTruthy();
  });
});

describe('the account menu', () => {
  const open = async () => {
    const bar = await mount();
    await act(async () => {
      fireEvent.click(bar.getByRole('button', { name: 'lecteur' }));
    });
    return bar;
  };

  it('holds the address, Réglages and the way out', async () => {
    const bar = await open();

    expect(bar.getByText('lecteur@exemple.fr')).toBeTruthy();
    // The progress ring of the bar is the way to /progression.
    expect(bar.queryByRole('link', { name: 'Progression' })).toBeNull();
    expect(bar.getByRole('link', { name: 'Réglages' }).getAttribute('href')).toBe('/reglages');
    expect(bar.getByRole('button', { name: 'Se déconnecter' })).toBeTruthy();
    expect(bar.queryByRole('link', { name: 'Administration' })).toBeNull();
  });

  it('shows the first name when there is one, and the address at the head of the menu', async () => {
    firstName = 'Ada';
    const bar = await mount();
    const button = bar.getByRole('button', { name: 'Ada' });
    expect(button.textContent).toContain('A');
    expect(bar.queryByRole('button', { name: 'lecteur' })).toBeNull();

    await act(async () => {
      fireEvent.click(button);
    });
    expect(bar.getByText('lecteur@exemple.fr')).toBeTruthy();
  });

  it('adds Administration for an administrator', async () => {
    role = 'admin';
    const bar = await open();

    expect(bar.getByRole('link', { name: 'Administration' }).getAttribute('href')).toBe(
      '/reglages/administration',
    );
  });

  /** On a phone the eye and the theme have no button of their own in the bar, so the menu
   * carries them first, as switches that say where they stand. */
  it('carries the eye and the theme for the widths where the bar does not', async () => {
    const bar = await open();

    const [eye, theme] = bar.getAllByRole('switch');
    expect(eye!.textContent).toBe(i18n.t('menu.hideAmounts'));
    expect(theme!.textContent).toBe(i18n.t('menu.themeDark'));
    for (const row of [eye!, theme!]) {
      expect(row.getAttribute('aria-checked')).toBe('false');
      expect(row.className).toContain('md:hidden');
    }
    expect(
      bar.getByRole('button', { name: i18n.t('menu.hideAmounts') }).closest('.md\\:flex'),
    ).toBeTruthy();

    await act(async () => {
      fireEvent.click(eye!);
    });
    expect(eye!.getAttribute('aria-checked')).toBe('true');
    expect(bar.getByRole('button', { name: i18n.t('menu.showAmounts') })).toBeTruthy();
  });

  it('opens from the keyboard, walks with the arrows and gives the focus back on Escape', async () => {
    const bar = await mount();
    const button = bar.getByRole('button', { name: 'lecteur' });
    button.focus();

    await press('ArrowDown');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.textContent).toBe(i18n.t('menu.hideAmounts'));
    await press('End');
    expect(document.activeElement?.textContent).toContain('Se déconnecter');
    await press('ArrowDown');
    expect(document.activeElement?.textContent).toBe(i18n.t('menu.hideAmounts'));
    await press('ArrowUp');
    expect(document.activeElement?.textContent).toContain('Se déconnecter');

    await press('Escape');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('closes when the browser dismisses it, and on following one of its links', async () => {
    const bar = await open();
    const button = bar.getByRole('button', { name: 'lecteur' });

    // A press outside is the browser's to read on a `popover="auto"`; it says so with `toggle`.
    const panel = document.querySelector('[popover="auto"]')!;
    await act(async () => {
      panel.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'closed' }));
    });
    expect(button.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      fireEvent.click(button);
    });
    await act(async () => {
      fireEvent.click(bar.getByRole('link', { name: 'Réglages' }));
    });
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
});
