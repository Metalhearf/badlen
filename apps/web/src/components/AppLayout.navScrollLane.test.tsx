import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { installLocalStorage } from '../test/localStorage';
import { installMatchMedia } from '../test/matchMedia';
import { achievementsFixture } from '../test/achievements';
import { reloadModuleGraph } from '../test/modules';

/**
 * The lane the sidebar's list leaves for its own scrollbar.
 *
 * Where a browser paints its scrollbars as an overlay -- no gutter reserved, a hairline
 * that thickens under the pointer -- the bar lands on top of whatever stands at the
 * scroller's inline end, and what stands there is the fold handle of a navigation entry.
 * Measured in a browser drawing them that way: the bar took the last 10px of the list, and
 * the handle is a 20px box flush against that edge, so half of it stopped answering a
 * click. The list now runs the full width of the panel and gives the width back as
 * padding, which moves the bar outwards into the panel's gutter and leaves the content
 * box exactly where it was.
 *
 * What a unit test can hold of that is the arithmetic, and only the arithmetic: nothing is
 * laid out here and no scrollbar is painted, so the overlap itself is invisible from here
 * and is not asserted. The two numbers must cancel or the whole list shifts sideways, a
 * worse defect than the one this repairs, and the borrowed width must be the panel's own
 * padding or the bar lands short of the edge -- or past it.
 */

installLocalStorage();

const { get, patch } = await import('../test/doubles/api');

beforeEach(() => {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
    return Promise.resolve({});
  });
  patch.mockImplementation((_path: string, _body?: unknown) => Promise.resolve({ ok: true }));
  localStorage.clear();
});

const { stubSession } = await import('../test/doubles/auth');
stubSession(() => ({ user: { id: 'u1', username: 'lecteur', isDemo: false }, logout: () => {} }));

afterEach(cleanup);

async function mount(narrow: boolean) {
  installMatchMedia(narrow);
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
  return container;
}

/**
 * One spacing step off an element, in the units its class names are written in.
 *
 * `null` rather than 0 for a missing one, so a rule that disappeared fails loudly instead
 * of reading as a lane of nothing.
 */
function step(el: Element, prefix: string): number | null {
  for (const name of el.classList) {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(name);
    if (match) return Number(match[1]);
  }
  return null;
}

describe("the lane the sidebar's list leaves for its scrollbar", () => {
  it.each([
    ['le rail', true],
    ['la barre large', false],
  ])('rend la gouttière au contenu dans %s', async (_name, narrow) => {
    const container = await mount(narrow);
    const aside = container.querySelector('aside.group')!;
    const list = aside.querySelector('nav[data-scroll-fade]')!;

    const panel = step(aside, 'px');
    const borrowed = step(list, '-mr');
    const given = step(list, 'pr');

    // A lane of nothing is the defect this repairs, so the panel has to have padding to
    // lend in the first place.
    expect(panel).toBeGreaterThan(0);
    // The scroller reaches the panel's border, which is where its bar then paints.
    expect(borrowed).toBe(panel);
    // And the content box does not move with it.
    expect(given).toBe(borrowed);
  });
});
