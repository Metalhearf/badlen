// @vitest-environment node
// Nothing here renders: the claim is about the requests the dialog puts on the wire.
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * What the real-estate dialog puts on the wire when it creates a property.
 *
 * The acquisition date and the start of the loan travel WITH the account creation, in the
 * POST and not in the PATCH that follows. Sent afterwards, an acquisition the route
 * refuses answers an account that already exists, leaving an untitled property behind and
 * a second one on the next attempt. Checked here on the requests, because that is the
 * shape of the defect: two requests where one is needed.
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
    institution: 'Banque du Toucan',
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

describe('the creation of a property', () => {
  it('carries the acquisition date in the account creation, and not in the patch that follows', async () => {
    post.mockResolvedValue({ id: 'acc-flat' });

    await saveProperty(null, draft());

    expect(bodyOf('/accounts', post.mock.calls)).toMatchObject({
      name: 'Appartement',
      type: 'real_estate',
      openedAt: '2015-01-15',
    });
    expect(bodyOf('/accounts/acc-flat', patch.mock.calls)).not.toHaveProperty('openedAt');
  });

  it('carries the start of the loan in the creation of the loan account', async () => {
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
    // The PATCH that follows carries only what the creation does not take: the terms of the
    // loan and the link to the property.
    expect(bodyOf('/accounts/acc-loan', patch.mock.calls)).toEqual({
      loanOriginalPrincipal: '200000',
      loanRatePct: '2.4',
      loanTermMonths: 240,
      linkedAccountId: 'acc-flat',
    });
  });
});

/**
 * A save whose LAST step fails, over a property and a loan that were written.
 *
 * Stating the loan's first outstanding balance reads /real-estate and posts back what the
 * schedule says. Thrown, that read's failure reached the dialog as a rejected save: the
 * reader was told nothing had been written over two accounts that existed, and saving
 * again gave them the property twice. So it is answered instead, and what is answered
 * names the loan, which is the one step left to replay.
 */
describe('a property created while /real-estate is unreachable', () => {
  const withLoan = () =>
    draft({ loan: { principal: '200000', rate: '2.4', term: '240', start: '2015-01-15' } });

  function creations() {
    const created = ['acc-flat', 'acc-loan'];
    post.mockImplementation((path: string) =>
      Promise.resolve(path === '/accounts' ? { id: created.shift() } : {}),
    );
  }

  it('is saved, and answers the loan whose balance is still unstated', async () => {
    creations();
    get.mockRejectedValue(new Error('502'));

    const unstated = await saveProperty(null, withLoan());

    expect(post.mock.calls.filter((c) => c[0] === '/accounts')).toHaveLength(2);
    expect(unstated).toEqual({ loanAccountId: 'acc-loan', propertyAccountId: 'acc-flat' });
  });

  it('answers the same loan when the balance itself is refused', async () => {
    const created = ['acc-flat', 'acc-loan'];
    post.mockImplementation((path: string) => {
      if (path === '/accounts') return Promise.resolve({ id: created.shift() });
      if (path === '/accounts/acc-loan/balance') return Promise.reject(new Error('502'));
      return Promise.resolve({});
    });
    get.mockResolvedValue({
      properties: [],
      loans: [{ accountId: 'acc-loan', schedule: { modelledBalance: 142350.5 } }],
      totals: {},
    });

    expect(await saveProperty(null, withLoan())).toEqual({
      loanAccountId: 'acc-loan',
      propertyAccountId: 'acc-flat',
    });
  });

  it('answers nothing when the balance does land', async () => {
    creations();
    get.mockResolvedValue({
      properties: [],
      loans: [{ accountId: 'acc-loan', schedule: { modelledBalance: 142350.5 } }],
      totals: {},
    });

    expect(await saveProperty(null, withLoan())).toBeNull();
    expect(bodyOf('/accounts/acc-loan/balance', post.mock.calls)).toEqual({
      balance: '142350.5',
    });
  });
});
