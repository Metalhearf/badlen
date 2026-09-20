import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import i18n from './i18n';
import { installLocalStorage } from './test/localStorage';
import { installMatchMedia } from './test/matchMedia';
import { achievementsFixture } from './test/achievements';

/**
 * The addresses this application used to answer on, entered the way a bookmark enters:
 * from the URL, through the real route table.
 *
 * The real-estate category was the one that read under a shape of address no other
 * category used -- `/immobilier`, while the nine others hung off `/patrimoine`. Moving it
 * cost nothing to write and everything to a reader who had put one of those addresses
 * aside, so what is pinned here is the promise rather than the move: every old address
 * still lands on the page it named, with the tab it named and the query it carried.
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

describe('les anciennes adresses de la categorie immobiliere', () => {
  it('mene l adresse nue sous /patrimoine', async () => {
    expect(await enterAt('/immobilier')).toBe('/patrimoine/immobilier');
  });

  it('y porte l onglet nomme', async () => {
    expect(await enterAt('/immobilier/mouvements')).toBe('/patrimoine/immobilier/mouvements');
  });

  /* Le premier onglet n ecrit pas de segment, ici comme partout ailleurs: une categorie
     seule EST son premier onglet. */
  it('rend le premier onglet a son adresse courte', async () => {
    expect(await enterAt('/immobilier/biens')).toBe('/patrimoine/immobilier');
  });

  /**
   * La question qui accompagne l adresse voyage avec elle.
   *
   * `?add=1` est le lien profond que la carte "completez votre patrimoine" ouvre pour
   * creer un bien: une redirection qui laisse tomber la requete mene le lecteur sur la
   * page sans faire le geste qu il a demande.
   */
  it('emporte la requete que l adresse portait', async () => {
    expect(await enterAt('/immobilier?add=1')).toBe('/patrimoine/immobilier?add=1');
  });

  /* Et la nouvelle adresse est une adresse, pas une redirection de plus. */
  it('laisse la nouvelle adresse ou elle est', async () => {
    expect(await enterAt('/patrimoine/immobilier')).toBe('/patrimoine/immobilier');
    cleanup();
    expect(await enterAt('/patrimoine/immobilier/mouvements')).toBe(
      '/patrimoine/immobilier/mouvements',
    );
  });
});
