import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';
import { ACCOUNT_CATEGORIES } from '@badlen/shared';

/**
 * The categories, nested under the one entry that opens the wealth screen.
 *
 * PATRIMOINE was a header over three siblings -- Comptes, Positions, Immobilier -- and the
 * screen under the first of them carried a rail of its own listing the same categories.
 * Two navigations for one section. What is held here is the shape that replaced them: one
 * entry, its categories hanging off it, and the two cross-cutting readings as tabs of the
 * screen rather than as entries of the sidebar.
 *
 * The fold is the part worth pinning hardest. It is remembered, it must not close under a
 * reader standing inside the section, and the handle must not offer a gesture that would
 * move nothing -- three rules that pulled against each other until they were written down.
 */

installLocalStorage();

/** Two categories, and one of them holding a single account: the case that used to be a
    shortcut straight past the category. */
const ACCOUNTS = [
  {
    id: 'acc-1',
    name: 'PEA Parquet Direct',
    type: 'pea',
    institution: 'Parquet Direct',
    currency: 'EUR',
    assetClass: 'equities',
    valueEur: '8000.00',
    archived: false,
    realEstateKind: null,
  },
  {
    id: 'acc-2',
    name: 'Compte courant',
    type: 'checking',
    institution: 'Banque du Toucan',
    currency: 'EUR',
    assetClass: 'cash',
    valueEur: '1200.00',
    archived: false,
    realEstateKind: null,
  },
  {
    id: 'acc-3',
    name: 'Appartement Lyon',
    type: 'real_estate',
    institution: null,
    currency: 'EUR',
    assetClass: 'real_estate',
    valueEur: '250000.00',
    archived: false,
    realEstateKind: 'residence_principale',
  },
];

const get = vi.fn((path: string) => {
  if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
  if (path === '/accounts') return Promise.resolve(ACCOUNTS);
  return Promise.resolve({});
});

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: (_path: string, _body?: unknown) => Promise.resolve({ ok: true }),
      del: (_path: string) => Promise.resolve({}),
      put: (_path: string, _body?: unknown) => Promise.resolve({ ok: true }),
      patch: (_path: string, _body?: unknown) => Promise.resolve({ ok: true }),
    },
  };
});

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }),
}));

/**
 * Mount the shell on one address. The wide sidebar, because the rail draws the entries
 * as icons and this file is about what the words say.
 */
async function mount(at: string) {
  installMatchMedia(false);
  vi.resetModules();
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
  // react-query settles on a macrotask, which `act` alone never lets through, and the
  // categories are drawn from the answer to /accounts.
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return container;
}

/** The sidebar's own links, by their words. */
function navLink(container: HTMLElement, name: string) {
  const aside = container.querySelector('aside.group')!;
  return within(aside as HTMLElement).getByRole('link', { name });
}

const foldHandle = (container: HTMLElement) =>
  within(container.querySelector('aside.group') as HTMLElement).queryByRole('button', {
    name: /les catégories$/,
  });

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  get.mockClear();
  localStorage.clear();
});

afterEach(cleanup);

describe('the categories under the Patrimoine entry', () => {
  it('nests them under that entry, each leading to its own category', async () => {
    const container = await mount('/');

    expect(navLink(container, 'Patrimoine').getAttribute('href')).toBe('/patrimoine');
    expect(navLink(container, 'Actions & Fonds').getAttribute('href')).toBe('/investissement');
    expect(navLink(container, 'Comptes courants').getAttribute('href')).toBe('/courant');
  });

  /**
   * A category holding a single account still leads to the category.
   *
   * Leading straight to the account while it is alone makes the destination depend on how
   * many accounts the reader has, and a destination that changes shape with the data is
   * one the reader cannot learn.
   */
  it('leads to the category even when it holds a single account', async () => {
    const container = await mount('/');

    const link = navLink(container, 'Comptes courants');
    expect(link.getAttribute('href')).toBe('/courant');
    expect(link.getAttribute('href')).not.toContain('/compte/');
  });

  /** Real estate has a screen of its own, being the one category whose body is not a table
      of accounts, but no address shape of its own: every category of the wealth section is
      read at the root, under its own word. */
  it('addresses real estate like every other category', async () => {
    const container = await mount('/');

    expect(navLink(container, 'Immobilier').getAttribute('href')).toBe('/immobilier');
  });

  /**
   * The order they come out in, and where it comes from.
   *
   * By weight, the list would reorder itself the day a value changed, and a reader whose
   * flat is worth twenty times their passbook would open the sidebar on real estate. They
   * come out in the shared order (`ACCOUNT_CATEGORIES`), from the commonest to the rarest,
   * the same on every surface that lists them.
   */
  it('lists them from the commonest to the rarest, and not by their weight', async () => {
    const container = await mount('/');
    const aside = container.querySelector('aside.group') as HTMLElement;

    const drawn = [...aside.querySelectorAll('a')]
      .filter((a) => ACCOUNT_CATEGORIES.includes(a.getAttribute('href')?.slice(1) ?? ''))
      .map((a) => a.textContent?.trim() ?? '');
    expect(drawn).toEqual(['Comptes courants', 'Actions & Fonds', 'Immobilier']);
  });

  it('carries no Comptes, Positions or Transactions entry', async () => {
    const container = await mount('/');
    const aside = container.querySelector('aside.group') as HTMLElement;

    for (const gone of ['Comptes', 'Positions', 'Transactions']) {
      expect(within(aside).queryByRole('link', { name: gone })).toBeNull();
    }
  });
});

describe('the fold of that list', () => {
  it('folds the categories when the reader asks, and remembers it', async () => {
    const container = await mount('/');
    expect(navLink(container, 'Actions & Fonds')).toBeTruthy();

    await act(async () => {
      fireEvent.click(foldHandle(container)!);
    });

    const aside = container.querySelector('aside.group') as HTMLElement;
    expect(within(aside).queryByRole('link', { name: 'Actions & Fonds' })).toBeNull();
    // The entry itself stays: it is the list under it that folds.
    expect(navLink(container, 'Patrimoine')).toBeTruthy();
    // And the choice is written where the section headers write theirs.
    expect(localStorage.getItem('badlen:nav:sections')).toContain('nav.entry.wealth');
  });

  /**
   * A reader who is INSIDE the section sees its categories, whatever they folded.
   *
   * Without that, folding the list and then opening a category leaves the reader on a
   * screen whose menu entry shows nothing: the page they are on has no place in the bar.
   */
  it('reopens the list on a route of the section, whatever fold is stored', async () => {
    localStorage.setItem('badlen:nav:sections', JSON.stringify({ 'nav.entry.wealth': true }));
    const container = await mount('/investissement');

    expect(navLink(container, 'Actions & Fonds')).toBeTruthy();
  });

  /**
   * And the Patrimoine entry knows it is open on a page that is not under its address.
   *
   * The section has its home at /patrimoine and each of its pages at the root, so a prefix
   * match is not enough to say the reader is inside it.
   */
  it('marks the Patrimoine entry on a page of the section', async () => {
    const container = await mount('/investissement/compte/acc-1');

    expect(navLink(container, 'Patrimoine').className).toContain('bg-brand-soft');
    cleanup();
    expect(navLink(await mount('/budget'), 'Patrimoine').className).not.toContain('bg-brand-soft');
  });

  /** And on real estate, which has a screen of its own without an address of its own. */
  it('reopens it on the real-estate category too', async () => {
    localStorage.setItem('badlen:nav:sections', JSON.stringify({ 'nav.entry.wealth': true }));
    const container = await mount('/immobilier');

    expect(navLink(container, 'Immobilier')).toBeTruthy();
  });

  /**
   * And the handle disappears for as long as that forced opening holds.
   *
   * Drawn, pressing it writes "folded" and moves nothing on screen; the group then shuts
   * by itself the moment the reader leaves the section, which reads as a fold nobody asked
   * for.
   */
  it('draws no handle while the route forces the list open', async () => {
    expect(foldHandle(await mount('/'))).toBeTruthy();
    cleanup();
    expect(foldHandle(await mount('/patrimoine'))).toBeNull();
    cleanup();
    expect(foldHandle(await mount('/immobilier'))).toBeNull();
  });
});

describe('the account menu, at the foot of the sidebar', () => {
  /**
   * Three dots, and not a caret.
   *
   * A caret is the drawing of a fold, and this button folds nothing: it opens a menu of
   * actions, sign-out among them. Nor the cog, which would promise settings while also
   * handing back a sign-out.
   */
  it('carries no drawing of a fold', async () => {
    const container = await mount('/');
    const aside = container.querySelector('aside.group') as HTMLElement;
    const account = within(aside).getByRole('button', { name: /lecteur/ });

    const marks = [...account.querySelectorAll('svg')].map((svg) => svg.innerHTML);
    const handle = foldHandle(container)!.querySelector('svg')!.innerHTML;
    expect(marks).not.toContain(handle);
  });
});
