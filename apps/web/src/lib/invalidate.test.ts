// @vitest-environment node
// Nothing here renders: the claim is about the keys a query client is asked to expire.
import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  invalidateAccount,
  invalidateLots,
  invalidateOperation,
  invalidateValuation,
  invalidateWealth,
} from './invalidate';
import { qk } from './queryKeys';

/**
 * What each intent expires, asserted on a client holding a real answer under every key
 * the app reads.
 *
 * The four hand-written lists this replaces disagreed with one another, and every
 * disagreement was a figure left on screen after the write that changed it. Asserting
 * the keys is asserting exactly that: a key this test says expires is a card that
 * refetches, and a key it does not name is a card still showing what it had.
 */
const SEEDED = [
  qk.accounts(),
  qk.positions(),
  qk.position('h1'),
  qk.positionComposition('h1'),
  qk.realEstate(),
  qk.dashboard('1y', 'all', false),
  qk.analytics('evolution', 'fr'),
  qk.insights('fr'),
  qk.accountPerformance('a1', '1y'),
  qk.accountVariations('1y'),
  qk.scopeAnalysis('/analysis/account/a1'),
  qk.balances('a1'),
  qk.fees(),
  qk.transactions(),
  qk.movements(['a1'], 50),
  qk.categories(),
  qk.categories('summary', '1y'),
  qk.budget('1y', 'all', false, '', '', 'fr'),
  qk.goals(),
] as const;

function seeded(): QueryClient {
  const client = new QueryClient();
  for (const key of SEEDED) client.setQueryData(key, 'the figure before the write');
  return client;
}

/** The keys whose cached answer is now marked stale, in the order this file seeds them. */
function expired(client: QueryClient): string[] {
  return SEEDED.filter((key) => client.getQueryState(key)?.isInvalidated === true).map((key) =>
    JSON.stringify(key),
  );
}

describe('invalidateWealth', () => {
  it('expires every answer computed from what wealth is worth', () => {
    const client = seeded();
    invalidateWealth(client);

    expect(expired(client)).toEqual([
      JSON.stringify(qk.accounts()),
      JSON.stringify(qk.positions()),
      JSON.stringify(qk.realEstate()),
      JSON.stringify(qk.dashboard('1y', 'all', false)),
      JSON.stringify(qk.analytics('evolution', 'fr')),
      JSON.stringify(qk.insights('fr')),
      JSON.stringify(qk.accountPerformance('a1', '1y')),
      JSON.stringify(qk.accountVariations('1y')),
      JSON.stringify(qk.scopeAnalysis('/analysis/account/a1')),
    ]);
  });

  it('leaves the operations alone, which no revaluation moves', () => {
    const client = seeded();
    invalidateWealth(client);

    expect(client.getQueryState(qk.transactions())?.isInvalidated).toBe(false);
    expect(client.getQueryState(qk.movements(['a1'], 50))?.isInvalidated).toBe(false);
  });

  it('leaves one line alone, which is not under the list of them all', () => {
    const client = seeded();
    invalidateWealth(client);

    // `['position', id]` is a family of its own and not a member of `['positions']`, so
    // the panel of one line is expired by the intents that name a holding, never by this.
    expect(client.getQueryState(qk.position('h1'))?.isInvalidated).toBe(false);
  });
});

describe('invalidateAccount', () => {
  it('adds the account balance history and the fee ledger to the wealth base', () => {
    const client = seeded();
    invalidateAccount(client, 'a1');

    expect(client.getQueryState(qk.balances('a1'))?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.fees())?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.accounts())?.isInvalidated).toBe(true);
  });

  it('leaves another account balance history alone', () => {
    const client = seeded();
    client.setQueryData(qk.balances('a2'), 'untouched');
    invalidateAccount(client, 'a1');

    expect(client.getQueryState(qk.balances('a2'))?.isInvalidated).toBe(false);
  });
});

describe('invalidateValuation', () => {
  it("expires the line's own answer, which a repair form is opened over", () => {
    const client = seeded();
    invalidateValuation(client, 'h1');

    expect(client.getQueryState(qk.position('h1'))?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.positionComposition('h1'))?.isInvalidated).toBe(true);
  });
});

describe('invalidateLots', () => {
  it('expires the operations list as well, where the order is a row', () => {
    const client = seeded();
    invalidateLots(client, 'h1');

    expect(client.getQueryState(qk.movements(['a1'], 50))?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.fees())?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.position('h1'))?.isInvalidated).toBe(true);
  });
});

describe('invalidateOperation', () => {
  it('expires every page that sums operations, the insight cards included', () => {
    const client = seeded();
    invalidateOperation(client);

    expect(expired(client)).toEqual([
      JSON.stringify(qk.dashboard('1y', 'all', false)),
      JSON.stringify(qk.insights('fr')),
      JSON.stringify(qk.transactions()),
      JSON.stringify(qk.movements(['a1'], 50)),
      JSON.stringify(qk.categories()),
      JSON.stringify(qk.categories('summary', '1y')),
      JSON.stringify(qk.budget('1y', 'all', false, '', '', 'fr')),
    ]);
  });

  it('leaves what only a revaluation moves alone', () => {
    const client = seeded();
    invalidateOperation(client);

    expect(client.getQueryState(qk.positions())?.isInvalidated).toBe(false);
    expect(client.getQueryState(qk.realEstate())?.isInvalidated).toBe(false);
  });
});

describe('the key factory', () => {
  it('mints a family whose prefix matches every answer under it', () => {
    const client = new QueryClient();
    client.setQueryData(qk.categories('summary', '3m'), 'a total');
    client.setQueryData(qk.categories('rules'), 'the rules');
    void client.invalidateQueries({ queryKey: qk.categories() });

    expect(client.getQueryState(qk.categories('summary', '3m'))?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.categories('rules'))?.isInvalidated).toBe(true);
  });
});
