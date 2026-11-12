import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import i18n from './i18n';
import { installLocalStorage } from './test/localStorage';
import { installMatchMedia } from './test/matchMedia';
import { achievementsFixture } from './test/achievements';

/**
 * The addresses of the wealth section, entered the way a link typed or sent enters: from
 * the URL, through the real route table.
 *
 * The section's home is /patrimoine and every page under it sits at the root, under its
 * own word: `/investissement`, `/immobilier`, `/operations`. The old addresses under
 * /patrimoine are not answered any more, on purpose, the app is in development, nobody
 * holds a bookmark to them, and a redirect kept for nobody is one more route to read.
 *
 * `App` and not a hand-written `<Routes>`, because a copy of the route table would answer
 * these cases while the application answered none of them.
 */

installLocalStorage();

const { get } = await import('./test/doubles/api');

beforeEach(() => {
  get.mockImplementation((path: string) => {
    if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
    if (path === '/accounts') return Promise.resolve([]);
    return Promise.resolve({});
  });
});

/* Signed in, without the round trip: what this file is about starts once the shell is
   mounted, and an unauthenticated reader is sent to /connexion before any of it. */
const { stubSession } = await import('./test/doubles/auth');
stubSession(() => ({
  user: { id: 'u1', username: 'lecteur', isDemo: false },
  loading: false,
  unreachable: false,
  logout: () => {},
}));
/** Enter by URL, then read where the router settled. */
async function enterAt(address: string) {
  window.history.pushState({}, '', address);
  const { App } = await import('./App');
  await act(async () => {
    render(<App />);
  });
  // The lazy chunk of the page landed on, then the queries it asks for: both settle on a
  // macrotask, which `act` alone never lets through. Ticked until the shell stops saying
  // it is loading rather than a fixed number of times: `Suspense` draws nothing while a
  // chunk is in flight and the page under it draws its skeleton while its query is, so a
  // body still carrying that line is not yet an answer about which page this address
  // serves, and five ticks was enough only while the machine was quiet.
  for (let tick = 0; tick < 40; tick++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    if (!document.body.textContent?.includes(i18n.t('loading'))) break;
  }
  return `${window.location.pathname}${window.location.search}`;
}

beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

beforeEach(() => {
  installMatchMedia(false);
  get.mockClear();
  localStorage.clear();
});

afterEach(cleanup);

/** What the router settled on and whether the page it drew is the 404. */
async function landing(address: string) {
  const at = await enterAt(address);
  const missing = document.body.textContent?.includes('Page introuvable') ?? false;
  cleanup();
  return { at, missing };
}

describe('the addresses of the wealth section', () => {
  /* Each one is an address rather than a redirect, and none of them is the not-found page. */
  it.each([
    '/patrimoine',
    '/investissement',
    '/investissement/mouvements',
    '/courant/compte/acc-1',
    '/immobilier',
    '/immobilier/mouvements',
    '/operations',
  ])('sert %s a sa place', async (address) => {
    expect(await landing(address)).toEqual({ at: address, missing: false });
  });

  /* The old ones redirect nowhere: nobody holds them in a bookmark. */
  it.each(['/patrimoine/investissement', '/patrimoine/immobilier', '/patrimoine/operations'])(
    'ne sert plus %s',
    async (address) => {
      expect(await landing(address)).toEqual({ at: address, missing: true });
    },
  );

  /**
   * An address the app does not know stays the not-found page.
   *
   * The categories are one route each rather than a parameter at the root: a `:category`
   * there would take `/budgte` for a category and send it to the wealth home instead of
   * saying the page does not exist.
   */
  it('leaves an unknown address to the not-found page', async () => {
    expect(await landing('/budgte')).toEqual({ at: '/budgte', missing: true });
    expect(await landing('/budgte/mouvements')).toEqual({
      at: '/budgte/mouvements',
      missing: true,
    });
  });
});

it('names the browser tab after the screen it shows', async () => {
  await enterAt('/budgte/mouvements');
  expect(document.title).toBe('Page introuvable · Badlen');
});
