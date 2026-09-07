import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Ce que le dialogue immobilier met sur le fil quand il cree un bien.
 *
 * La date d'acquisition et le debut du pret voyagent AVEC la creation du compte, dans le
 * POST et non dans le PATCH qui suit. Envoyees apres, une acquisition que la route refuse
 * -- une annee mal tapee, et les murs n'ont pas de lendemain -- repondait a un compte deja
 * cree: un bien sans categorie, sans surface et sans valeur restait en base, le dialogue
 * restait ouvert, et un second essai en laissait un deuxieme. Verifie ici sur les
 * requetes, parce que c'est la forme du defaut: deux requetes la ou il en faut une.
 */

const post = vi.fn();
const patch = vi.fn();
const get = vi.fn();

vi.mock('../../lib/api', () => ({
  api: {
    get: (path: string) => get(path),
    post: (path: string, body?: unknown) => post(path, body),
    patch: (path: string, body?: unknown) => patch(path, body),
    del: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const { saveProperty } = await import('./saveProperty');

function draft(over: Record<string, unknown> = {}) {
  return {
    name: 'Appartement',
    institution: 'Crédit Agricole',
    kind: 'appartement',
    value: '300000',
    openedAt: '2015-01-15',
    area: '68',
    builtYear: '1974',
    address: '3 rue des Lilas',
    details: {},
    isScpi: false,
    loan: { principal: '', rate: '', term: '', start: '' },
    loanName: 'Prêt immobilier',
    ...over,
  } as Parameters<typeof saveProperty>[1];
}

const bodyOf = (path: string, calls: typeof post.mock.calls) =>
  calls.find((c) => c[0] === path)![1] as Record<string, unknown>;

afterEach(() => vi.clearAllMocks());

describe('la creation d un bien', () => {
  it('porte la date d acquisition dans la creation du compte, pas dans le patch qui suit', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });

    await saveProperty(null, draft());

    expect(bodyOf('/accounts', post.mock.calls)).toMatchObject({
      name: 'Appartement',
      type: 'real_estate',
      openedAt: '2015-01-15',
    });
    expect(bodyOf('/accounts/acc-flat', patch.mock.calls)).not.toHaveProperty('openedAt');
  });

  it('porte le debut du pret dans la creation du compte de pret', async () => {
    const created = ['acc-flat', 'acc-loan'];
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/accounts' ? { id: created.shift() } : {}),
    );
    get.mockResolvedValue({ properties: [], loans: [], totals: {} });

    await saveProperty(
      null,
      draft({ loan: { principal: '200000', rate: '2.4', term: '240', start: '2015-01-15' } }),
    );

    const creations = post.mock.calls.filter((c) => c[0] === '/accounts').map((c) => c[1]);
    expect(creations).toHaveLength(2);
    expect(creations[1]).toMatchObject({ type: 'loan', openedAt: '2015-01-15' });
    // Le PATCH qui suit ne porte plus que ce que la creation ne prend pas: les conditions
    // du pret et le lien vers le bien.
    expect(bodyOf('/accounts/acc-loan', patch.mock.calls)).toEqual({
      loanOriginalPrincipal: '200000',
      loanRatePct: '2.4',
      loanTermMonths: 240,
      linkedAccountId: 'acc-flat',
    });
  });
});
