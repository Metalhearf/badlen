import { describe, it, expect, vi } from 'vitest';
import { DashboardController } from './dashboard.controller';

/**
 * The two query parameters, and the asymmetry that used to sit between them:
 * `window` was filtered against TIME_WINDOWS while `category` was passed through
 * untouched, so any string reached the service. No account could match it, so the
 * response was a dashboard of zeros rather than an error — silent, and impossible
 * to tell from an account with nothing in it.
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
      expect((await call('1y', c))[2]).toBe(c);
    }
  });

  it('accepte aussi les categories que seul l API expose', async () => {
    const { call } = makeController();
    // Real categories with real accounts, absent from Dashboard.tsx's selector.
    for (const c of ['passif', 'immobilier', 'objets']) {
      expect((await call('1y', c))[2]).toBe(c);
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

  it('filtre la fenetre comme avant, avec 1y par defaut', async () => {
    const { call } = makeController();
    expect((await call('7d'))[1]).toBe('7d');
    expect((await call('nimportequoi'))[1]).toBe('1y');
    expect((await call())[1]).toBe('1y');
  });
});
