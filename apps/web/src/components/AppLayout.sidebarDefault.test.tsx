import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';

/**
 * Which sidebar the reader gets before they have said, and that saying so wins.
 *
 * The sidebar appears at Tailwind's `md`, 768 px, and used to keep its full 248 px there,
 * leaving a tablet in portrait 520 px of content for pages drawn for far more. A measured
 * sweep found ten families of cut text at that width against three at 390 px. The narrow
 * rail is therefore the default between `md` and `lg`, which is worth 176 px of content.
 *
 * What a default must not do is overwrite a choice, and that is what these tests are for.
 * `sidebarCollapsed` is absent from the store until the toggle is worked; the viewport is
 * consulted only in that absence, so the band cannot fold a sidebar the reader opened, and
 * cannot open one they folded. The four cases below are the whole truth table.
 *
 * What is NOT asserted here is width in pixels, because jsdom lays nothing out: the 72 and
 * the 248 were measured in a real browser, along with the toggle being reachable on a touch
 * screen, where `group-hover:` never fires. What is asserted is what the reader sees of the
 * difference — the wordmark shrinks to its initial, the tagline goes — and which of the two
 * states the layout chose, which is the part that regresses silently.
 */

installLocalStorage();

const get = vi.fn((path: string) => {
  if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
  return Promise.resolve({});
});
const patch = vi.fn((_path: string, _body?: unknown) => Promise.resolve({ ok: true }));

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: (path: string, body?: unknown) => patch(path, body),
      del: (_path: string) => Promise.resolve({}),
      put: (path: string, body?: unknown) => patch(path, body),
      patch: (path: string, body?: unknown) => patch(path, body),
    },
  };
});

vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }),
}));

/** `badlen-sidebar` holds the word, not a boolean: this is what the app already wrote. */
const CACHE_KEY = 'badlen-sidebar';

/**
 * Mount the shell at the given viewport band.
 *
 * `narrow` is fed to the stubbed `matchMedia`, which answers it for every query, and the
 * layout asks exactly one. The modules are reset first because the preferences store seeds
 * itself from localStorage when it loads, so a value written for a test has to be in place
 * before the import, not after it.
 */
async function mount(narrow: boolean) {
  installMatchMedia(narrow);
  vi.resetModules();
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
  return container;
}

/**
 * Folded or open, read off what the reader can actually see rather than off a class name:
 * the rail carries the wordmark's initial alone and drops the tagline, the wide sidebar
 * spells the name out and keeps it.
 */
function sidebar(container: HTMLElement): 'rail' | 'wide' {
  const aside = container.querySelector('aside.group');
  if (!aside) throw new Error('no sidebar rendered');
  const wordmark = aside.querySelector('a[aria-label="Badlen"]')?.textContent ?? '';
  const tagline = aside.querySelector('p')?.textContent ?? '';
  if (wordmark === 'B' && tagline !== i18n.t('app.tagline')) return 'rail';
  if (wordmark === 'Badlen' && tagline === i18n.t('app.tagline')) return 'wide';
  throw new Error(`sidebar in neither state: wordmark ${wordmark}, tagline ${tagline}`);
}

/** The toggle is the aside's own first button, before any navigation entry. */
const toggle = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>('aside.group > button')!;

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  get.mockClear();
  patch.mockClear();
  localStorage.clear();
});

afterEach(cleanup);

describe('quelle barre laterale le lecteur obtient', () => {
  it('donne le rail entre md et lg quand le lecteur n a jamais choisi', async () => {
    expect(sidebar(await mount(true))).toBe('rail');
  });

  it('laisse la barre large a lg et au-dela, comme avant', async () => {
    expect(sidebar(await mount(false))).toBe('wide');
  });

  it('garde la barre large entre md et lg quand le lecteur l a ouverte', async () => {
    localStorage.setItem(CACHE_KEY, 'expanded');
    expect(sidebar(await mount(true))).toBe('wide');
  });

  it('garde le rail a lg et au-dela quand le lecteur l a replie', async () => {
    localStorage.setItem(CACHE_KEY, 'collapsed');
    expect(sidebar(await mount(false))).toBe('rail');
  });

  /**
   * The escape hatch, from the side that needs it: a reader on a tablet who wants the
   * labels back. One tap has to turn the default into a choice, or the next mount would
   * consult the viewport again and fold what they just opened.
   */
  it('transforme le defaut en choix des le premier appui', async () => {
    const container = await mount(true);
    expect(sidebar(container)).toBe('rail');

    await act(async () => {
      fireEvent.click(toggle(container));
    });

    expect(sidebar(container)).toBe('wide');
    expect(localStorage.getItem(CACHE_KEY)).toBe('expanded');
    expect(patch).toHaveBeenCalledWith('/auth/me/preferences', { sidebarCollapsed: false });
  });

  /**
   * The shell is for going places, and adding something is not one. The action moved
   * to the accounts home, which is where the reader looks at what they own and can
   * see what is missing; `Accounts.test.tsx` holds the arrival.
   *
   * Asserted on both states of the sidebar, because the folded one drew it too: it
   * was the one filled square in the rail, and a rail entry is exactly the kind of
   * thing that survives a removal from the branch beside it.
   */
  it.each([
    ['le rail', true],
    ['la barre large', false],
  ])('ne garde plus d action d ajout dans %s', async (_name, narrow) => {
    const container = await mount(narrow);
    const aside = container.querySelector('aside.group')!;
    expect(aside.querySelectorAll('a[href^="/ajouter"]')).toHaveLength(0);
  });
});
