import { describe, it, expect, vi } from 'vitest';
import { DashboardController } from './dashboard.controller';

/**
 * The two query parameters, and the asymmetry they must not fall back into: filtering
 * `window` against TIME_WINDOWS while passing `category` through untouched lets any
 * string reach the service. No account can match it, so the response is a dashboard of
 * zeros rather than an error, silent and impossible to tell from an account with nothing
 * in it.
 */
function makeController() {
  const dashboard = { build: vi.fn().mockResolvedValue({}) };
  const controller = new DashboardController(dashboard as never);
  const user = { id: 'u1' } as never;
  const call = async (window?: string, category?: string) => {
    await controller.get(user, window, category);
    return dashboard.build.mock.calls.at(-1)!;
  };
  return { call, dashboard };
}

describe('DashboardController: filtrage des parametres', () => {
  it('accepte les six categories que le selecteur propose', async () => {
    const { call } = makeController();
    for (const c of ['investissement', 'courant', 'livret', 'crypto', 'crowdlending', 'autre']) {
      expect((await call('1y', c))[2]).toEqual([c]);
    }
  });

  it('accepte aussi les categories que seul l API expose', async () => {
    const { call } = makeController();
    // Real categories with real accounts, absent from Dashboard.tsx's selector.
    for (const c of ['passif', 'immobilier', 'objets']) {
      expect((await call('1y', c))[2]).toEqual([c]);
    }
  });

  it('retombe sur toutes les categories quand la valeur est inconnue', async () => {
    const { call } = makeController();
    expect((await call('1y', 'nimportequoi'))[2]).toBeNull();
    expect((await call('1y', 'Investissement'))[2]).toBeNull(); // la casse compte
    expect((await call('1y', ''))[2]).toBeNull();
  });

  it('traite all comme aucune categorie', async () => {
    const { call } = makeController();
    expect((await call('1y', 'all'))[2]).toBeNull();
  });

  // The multi-select's own request: the reader ticks two boxes and the route has to
  // read them as one filter rather than as one category with a strange name.
  it('accepte plusieurs categories separees par des virgules', async () => {
    const { call } = makeController();
    expect((await call('1y', 'livret,crypto'))[2]).toEqual(['crypto', 'livret']);
    expect((await call('1y', 'courant,livret,investissement'))[2]).toEqual([
      'courant',
      'investissement',
      'livret',
    ]);
  });

  // One set, one answer, one cache entry: the order the boxes were ticked in is not
  // part of the question, and neither is a name sent twice.
  it('lit une liste comme un ensemble, sans ordre ni doublon', async () => {
    const { call } = makeController();
    expect((await call('1y', 'crypto,livret'))[2]).toEqual(['crypto', 'livret']);
    expect((await call('1y', 'livret,crypto,livret'))[2]).toEqual(['crypto', 'livret']);
  });

  // Same fallback as a single typo, and the same one the screen makes of an empty
  // tick-list: everything. A list where one name is a typo keeps the names that are not.
  it('ignore les noms inconnus d une liste, et retombe sur tout si aucun ne survit', async () => {
    const { call } = makeController();
    expect((await call('1y', 'livret,nimportequoi'))[2]).toEqual(['livret']);
    expect((await call('1y', 'nimportequoi,,autrechose'))[2]).toBeNull();
    expect((await call('1y', 'all,livret'))[2]).toEqual(['livret']);
  });

  it('filtre la fenetre comme avant, avec 1y par defaut', async () => {
    const { call } = makeController();
    expect((await call('7d'))[1]).toBe('7d');
    expect((await call('nimportequoi'))[1]).toBe('1y');
    expect((await call())[1]).toBe('1y');
  });
});
