import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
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
 * /patrimoine are not answered any more, on purpose -- the app is in development, nobody
 * holds a bookmark to them, and a redirect kept for nobody is one more route to read.
 *
 * `App` and not a hand-written `<Routes>`, because a copy of the route table would answer
 * these cases while the application answered none of them.
 */

installLocalStorage();

const get = vi.fn((path: string) => {
  if (path.startsWith('/achievements')) return Promise.resolve(achievementsFixture([]));
  if (path === '/accounts') return Promise.resolve([]);
  return Promise.resolve({});
});

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    api: {
      get: (path: string) => get(path),
      post: () => Promise.resolve({ ok: true }),
      del: () => Promise.resolve({}),
      put: () => Promise.resolve({ ok: true }),
      patch: () => Promise.resolve({ ok: true }),
    },
  };
});

/* Signed in, without the round trip: what this file is about starts once the shell is
   mounted, and an unauthenticated reader is sent to /connexion before any of it. */
vi.mock('./auth/AuthProvider', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({
    user: { id: 'u1', username: 'lecteur', isDemo: false },
    loading: false,
    unreachable: false,
    logout: () => {},
  }),
}));

/** Enter by URL, then read where the router settled. */
async function enterAt(address: string) {
  window.history.pushState({}, '', address);
  const { App } = await import('./App');
  await act(async () => {
    render(<App />);
  });
  // The lazy chunk of the page landed on, then the queries it asks for: both settle on a
  // macrotask, which `act` alone never lets through.
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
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

describe('les adresses de la section patrimoine', () => {
  /* Chacune est une adresse, pas une redirection, et aucune n est la page introuvable. */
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

  /* Les anciennes ne renvoient nulle part: personne ne les tient en favori. */
  it.each(['/patrimoine/investissement', '/patrimoine/immobilier', '/patrimoine/operations'])(
    'ne sert plus %s',
    async (address) => {
      expect(await landing(address)).toEqual({ at: address, missing: true });
    },
  );

  /**
   * Une adresse inconnue reste la page introuvable.
   *
   * Les categories sont une route chacune et pas un parametre a la racine: un
   * `:category` la aurait pris `/budgte` pour une categorie et l aurait renvoye vers
   * l accueil du patrimoine au lieu de dire que la page n existe pas.
   */
  it('laisse une adresse inconnue a la page introuvable', async () => {
    expect(await landing('/budgte')).toEqual({ at: '/budgte', missing: true });
    expect(await landing('/budgte/mouvements')).toEqual({
      at: '/budgte/mouvements',
      missing: true,
    });
  });
});
