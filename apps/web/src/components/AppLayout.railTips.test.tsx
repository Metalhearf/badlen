import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import i18n from '../i18n';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';

/**
 * How the folded sidebar says the name of a control that has been reduced to its icon.
 *
 * It used to say it through `title`, and a `title` is two separate promises broken at
 * once. What it draws is the browser's own tooltip: the system font at the system size
 * after the system's delay, the one thing on screen the app has no say over, in a rail
 * where everything else is the app's own type. And what it names is nothing at all
 * until the pointer rests -- lucide hides an icon from the accessibility tree, so an
 * entry whose only text was in its `title` was a link with no name to anybody reading
 * the page with something other than their eyes.
 *
 * So the two halves are split, and this holds both: `aria-label` is the name and is
 * always there, `RailTip` is the drawing and appears on hover *and* on focus. Neither
 * can be checked by looking at the other, which is why the `title` assertion below is
 * spelled out separately from the name assertion: a name query answers just as happily
 * off a `title`, so it would go on passing the day somebody puts one back.
 *
 * What is NOT asserted here is where the card lands, because jsdom lays nothing out and
 * every rectangle it reports is zero. The placement -- beside the entry, clear of the
 * rail's scrollbar, inside the window at the top and at the bottom of the list -- was
 * measured in a real browser at four window sizes. What a test can hold is that the
 * card is not inside the sidebar's own scroller, which is the property that made it
 * invisible in the first place, and that is the last assertion of the file.
 */

installLocalStorage();

const get = vi.fn((path: string) => {
  if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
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

/** `badlen-sidebar` holds the word, not a boolean: this is what the app already writes. */
const CACHE_KEY = 'badlen-sidebar';

async function mount(collapsed: boolean) {
  localStorage.setItem(CACHE_KEY, collapsed ? 'collapsed' : 'expanded');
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
  // The progress chip waits on `/achievements`, and a query settles on a macrotask
  // rather than inside `act`.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return container.querySelector('aside.group') as HTMLElement;
}

/** The card, wherever in the document it ended up. */
const card = () => document.body.querySelector('[role="tooltip"]');

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  get.mockClear();
  localStorage.clear();
});

afterEach(cleanup);

describe('the names of the folded sidebar', () => {
  it('exposes no native tooltip at all', async () => {
    const aside = await mount(true);
    const native = [...aside.querySelectorAll('[title]')].map(
      (el) => `${el.tagName.toLowerCase()}[title="${el.getAttribute('title')}"]`,
    );
    expect(native).toEqual([]);
  });

  it('keeps the name of every entry, of the progress block and of the account', async () => {
    const aside = await mount(true);
    const scope = within(aside);
    // One query per shape rather than per entry: the point is that a name exists at
    // all where only an icon is drawn, and `nav.dashboard` is the first of the twelve.
    expect(scope.getByRole('link', { name: i18n.t('nav.dashboard') })).toBeTruthy();
    expect(scope.getByRole('link', { name: i18n.t('title', { ns: 'progress' }) })).toBeTruthy();
    expect(scope.getByRole('button', { name: 'lecteur' })).toBeTruthy();
    // And every entry of the list carries one, read off the attribute so a missing
    // label is named rather than counted.
    const unnamed = [...aside.querySelectorAll('nav a')]
      .filter((a) => !a.getAttribute('aria-label')?.trim())
      .map((a) => a.getAttribute('href'));
    expect(unnamed).toEqual([]);
  });

  it('opens the card from the keyboard alone, and closes it on leaving', async () => {
    const aside = await mount(true);
    const first = aside.querySelector('nav a') as HTMLAnchorElement;
    expect(card()).toBeNull();

    await act(async () => {
      first.focus();
    });
    expect(card()?.textContent).toContain(i18n.t('nav.dashboard'));

    await act(async () => {
      first.blur();
    });
    expect(card()).toBeNull();
  });

  it('takes the card out of the sidebar scroller, which would have clipped it', async () => {
    const aside = await mount(true);
    await act(async () => {
      (aside.querySelector('nav a') as HTMLAnchorElement).focus();
    });
    const tip = card()!;
    expect(tip.parentElement).toBe(document.body);
    expect(tip.closest('aside')).toBeNull();
  });

  it('says nothing more when unfolded: the name is written and there is no card', async () => {
    const aside = await mount(false);
    expect([...aside.querySelectorAll('[title]')]).toEqual([]);
    const labelled = [...aside.querySelectorAll('nav a[aria-label]')].map((a) =>
      a.getAttribute('href'),
    );
    expect(labelled).toEqual([]);

    await act(async () => {
      (aside.querySelector('nav a') as HTMLAnchorElement).focus();
    });
    expect(card()).toBeNull();
  });
});
