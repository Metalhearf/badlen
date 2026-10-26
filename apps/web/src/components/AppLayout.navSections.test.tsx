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
 * The sidebar has one shape: a title folds, an entry leads.
 *
 * It had three. Two groups were a title folding its entries, PATRIMOINE was a rule
 * followed by a single entry that was at once a destination and a container -- its fold
 * handle a second, tiny target beside the word -- and the last group was a rule with no
 * title at all, so the same rule meant two different things. What is held here is the
 * grammar that replaced them: three groups, three titles, no rule, and no entry that
 * opens a level of its own.
 *
 * The fold is the part worth pinning hardest. It is remembered, and it must not close
 * under a reader standing inside the section.
 */

installLocalStorage();

const { get } = await import('../test/doubles/api');

beforeEach(() => {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
    return Promise.resolve({});
  });
});

const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));

/**
 * Mount the shell on one address. The wide sidebar, because the rail draws the entries
 * as icons and this file is about what the words say.
 */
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
  // react-query settles on a macrotask, which `act` alone never lets through.
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  return container;
}

const sidebar = (container: HTMLElement) => container.querySelector('aside.group') as HTMLElement;

/** The sidebar's own links, by their words. */
function navLink(container: HTMLElement, name: string) {
  return within(sidebar(container)).getByRole('link', { name });
}

/** A group's title, which is the control that folds it -- when it is one. */
const title = (container: HTMLElement, name: string) =>
  within(sidebar(container)).getByRole('button', { name });

/** The titles as drawn, each with the entries written under it. */
const groupsOf = (container: HTMLElement) =>
  [...sidebar(container).querySelectorAll('nav > div')].map((group) => [
    group.firstElementChild?.textContent?.trim(),
    [...group.querySelectorAll('a')].map((a) => a.textContent?.trim()),
  ]);

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  get.mockClear();
  localStorage.clear();
});

afterEach(cleanup);

describe('the three groups', () => {
  it('draws one title per group, each over the entries written under it', async () => {
    const container = await mount('/');

    expect(groupsOf(container)).toEqual([
      ['Gérer', ['Synthèse', 'Patrimoine', 'Budget', 'Objectifs', 'Conseils']],
      ['Analyser', ['Évolution', 'Performance', 'Frais', 'Projections', 'Parcours']],
      ['Comprendre', ['Apprendre', 'Simulateurs']],
    ]);
  });

  /** No rule anywhere: the titles are what separates the groups. */
  it('draws no divider between them', async () => {
    const container = await mount('/');

    expect(sidebar(container).querySelectorAll('nav .bg-line')).toHaveLength(0);
  });

  /** One word a line, which is what the reader scans. */
  it('spells every entry in no more than two words', async () => {
    const container = await mount('/');

    const long = [...sidebar(container).querySelectorAll('nav a')]
      .map((a) => a.textContent?.trim() ?? '')
      .filter((text) => text.split(/\s+/).length > 2);
    expect(long).toEqual([]);
  });
});

describe('the Patrimoine entry', () => {
  /** The entry is spelt like the screen it opens, and like the address: three words
      that have to be one, or the menu announces a page the reader does not land on. */
  it('leads to the wealth screen', async () => {
    const container = await mount('/');

    expect(navLink(container, 'Patrimoine').getAttribute('href')).toBe('/patrimoine');
  });

  /**
   * And it knows it is open on a page that is not under its address.
   *
   * The section has its home at /patrimoine and each of its pages at the root, so a prefix
   * match is not enough to say the reader is inside it.
   */
  it('is marked on a page of the section', async () => {
    const container = await mount('/investissement/compte/acc-1');

    expect(navLink(container, 'Patrimoine').className).toContain('bg-brand-soft');
    cleanup();
    expect(navLink(await mount('/budget'), 'Patrimoine').className).not.toContain('bg-brand-soft');
  });

  /** It leads, and nothing more: the categories that used to hang off it are reached from
      the screen itself. */
  it('opens no level of its own', async () => {
    const container = await mount('/patrimoine');

    expect(within(sidebar(container)).queryByRole('link', { name: 'Actions & fonds' })).toBeNull();
    expect(get).not.toHaveBeenCalledWith('/accounts');
  });
});

describe('the fold of a group', () => {
  it('folds its entries when the reader asks, and remembers it', async () => {
    const container = await mount('/');

    await act(async () => {
      fireEvent.click(title(container, 'Analyser'));
    });

    expect(within(sidebar(container)).queryByRole('link', { name: 'Performance' })).toBeNull();
    expect(title(container, 'Analyser').getAttribute('aria-expanded')).toBe('false');
    expect(localStorage.getItem('badlen:nav:sections')).toContain('nav.section.analyse');
  });

  /**
   * A reader who is INSIDE the group sees its entries, whatever they folded.
   *
   * Without that, folding a group and then walking into it leaves the reader on a screen
   * with no place in the bar.
   */
  it('reopens on a route of the group, whatever fold is stored', async () => {
    localStorage.setItem('badlen:nav:sections', JSON.stringify({ 'nav.section.analyse': false }));
    const container = await mount('/performance');

    expect(navLink(container, 'Performance')).toBeTruthy();
  });

  /**
   * And while that override holds, the title is a word rather than a control.
   *
   * Drawn as one, pressing it writes "folded" and moves nothing on screen; the group
   * then shuts by itself the moment the reader leaves it, which reads as a fold nobody
   * asked for.
   */
  it('offers no handle on the group the reader is standing in', async () => {
    const container = await mount('/performance');
    const aside = sidebar(container);

    expect(within(aside).queryByRole('button', { name: 'Analyser' })).toBeNull();
    expect(groupsOf(container)[1]![0]).toBe('Analyser');
    expect(title(container, 'Comprendre').getAttribute('aria-expanded')).toBe('true');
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
    const account = within(sidebar(container)).getByRole('button', { name: /lecteur/ });

    const marks = [...account.querySelectorAll('svg')].map((svg) => svg.innerHTML);
    const caret = title(container, 'Analyser').querySelector('svg')!.innerHTML;
    expect(marks).not.toContain(caret);
  });
});
