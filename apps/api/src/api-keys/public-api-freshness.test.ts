import { describe, it, expect } from 'vitest';
import 'reflect-metadata';
import { PublicApiController } from './public-api.controller';
import { collectRoutes } from '../common/controller-routes';

/**
 * Every figure this API hands to a program says what it rests on.
 *
 * The screens learned this over sections 8 and 15: a total built from a missing price
 * wears a marker and a sentence, because a line with no known price weighs zero and a
 * source outage would otherwise read as a portfolio that shrank. The `/v1` surface is
 * the same totals with no screen around them, read by an MCP client that will restate
 * `net` as a fact, so the freshness has to travel inside the payload or it does not
 * travel at all.
 *
 * This is the guard for the route added tomorrow: the table below is compared to the
 * GET routes actually declared on the controller, so a new one cannot be shipped
 * without stating how the freshness of its numbers reaches the caller, and the routes
 * that answer `pricing` are called for real and must return it.
 */

type Carries =
  /** A `pricing` block ({pricedHoldings, unpricedHoldings, asOf}) sits in the payload. */
  | 'pricing'
  /** Each row carries the date of its own figure; there is no total to qualify. */
  | 'per-row'
  /** A sentence inside the rendered text says how many lines are missing. */
  | 'sentence'
  /** No figure here rests on a fetched price. */
  | 'no-price'
  /**
   * Built from stored points: a `seriesGap` block names the ones taken while a price
   * was missing, and a `seriesAssumption` block the ones rebuilt at today's quantity.
   */
  | 'series-gap'
  /** Rests on prices, does not say so yet, with the reason it is not done here. */
  | 'gap';

/**
 * A handler this test can call: one that answers from the authenticated user and the
 * scopes the key carries, both of which the guard resolves rather than the caller.
 */
type ReadHandler = {
  [K in keyof PublicApiController]: PublicApiController[K] extends (
    user: never,
    held: never,
  ) => unknown
    ? K
    : never;
}[keyof PublicApiController];

interface RouteDecision {
  route: string;
  /** Controller method, when this test calls it to check the answer. */
  handler?: ReadHandler;
  carries: Carries;
  why: string;
}

const V1_READ_ROUTES: RouteDecision[] = [
  {
    route: 'GET /v1/net-worth',
    handler: 'netWorth',
    carries: 'pricing',
    why: 'gross/liabilities/net and the allocation are the valuation totals themselves',
  },
  {
    route: 'GET /v1/accounts',
    handler: 'accounts',
    carries: 'pricing',
    why: 'each account carries its own priceAsOf/unpriced count, plus the roll-up for the list',
  },
  {
    route: 'GET /v1/positions',
    handler: 'positionsList',
    carries: 'pricing',
    why: 'PositionsService has answered a pricing summary since the price-freshness work',
  },
  {
    route: 'GET /v1/insights',
    carries: 'sentence',
    why: 'cards are ready-to-render text, so the gap is a sentence in the detail line',
  },
  {
    route: 'GET /v1/prices',
    carries: 'per-row',
    why: 'this route IS the prices: every row carries its own date, and a missing one is an absent row',
  },
  {
    route: 'GET /v1/transactions',
    carries: 'no-price',
    why: 'stored amounts written by the reader or an import, no fetched price involved',
  },
  {
    route: 'GET /v1/performance',
    handler: 'performance',
    carries: 'series-gap',
    why: 'every return is chained from the month-end points, so the ones taken while a price was missing are named',
  },
  {
    route: 'GET /v1/evolution',
    handler: 'evolution',
    carries: 'series-gap',
    why: 'same sampled points as performance: a point taken during an outage is understated for good',
  },
];

const user = { id: 'u1', email: 'a@b.c', username: 'u' } as never;

const PRICING = { pricedHoldings: 3, unpricedHoldings: 2, asOf: '2026-03-02' };

/** A handler as the guard reaches it: the key's owner, and a key carrying no read scope. */
function answerOf(
  ctrl: PublicApiController,
  handler: ReadHandler,
): Promise<Record<string, unknown>> {
  const fn = ctrl[handler] as (user: never, held: never) => Promise<Record<string, unknown>>;
  return fn.call(ctrl, user, [] as never);
}
const SERIES_GAP = { incompletePoints: 2, firstDate: '2026-03-01', lastDate: '2026-03-02' };
const ASSUMPTION = { assumedPoints: 4, firstDate: '2019-01-31', lastDate: '2019-04-30' };

function makeController() {
  const valuation = {
    computeForUser: () =>
      Promise.resolve({
        netWorth: { gross: '1000.00', liabilities: '0.00', net: '1000.00' },
        allocation: [],
        accounts: [],
        pricing: PRICING,
      }),
  };
  const positions = {
    computeForUser: () =>
      Promise.resolve({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
        movements: [],
        pricing: PRICING,
      }),
  };
  const analytics = {
    build: () =>
      Promise.resolve({ series: [], seriesGap: SERIES_GAP, seriesAssumption: ASSUMPTION }),
    performance: () =>
      Promise.resolve({ summary: {}, seriesGap: SERIES_GAP, seriesAssumption: ASSUMPTION }),
  };
  return new PublicApiController(
    valuation as never,
    {} as never,
    {} as never,
    positions as never,
    analytics as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

describe('the /v1 surface says what its figures rest on', () => {
  it('has a stated decision for every GET route it declares', () => {
    const declared = collectRoutes()
      .filter((r) => r.startsWith('GET /v1/'))
      .sort();
    expect(declared).toEqual(V1_READ_ROUTES.map((r) => r.route).sort());
  });

  it('gives a reason with every decision', () => {
    for (const r of V1_READ_ROUTES) expect(r.why.length, r.route).toBeGreaterThan(20);
  });

  for (const decision of V1_READ_ROUTES.filter((r) => r.carries === 'pricing')) {
    it(`${decision.route} answers the pricing block`, async () => {
      const ctrl = makeController();
      const payload = await answerOf(ctrl, decision.handler!);
      expect(payload.pricing, decision.route).toEqual(PRICING);
    });
  }

  for (const decision of V1_READ_ROUTES.filter((r) => r.carries === 'series-gap')) {
    it(`${decision.route} answers the seriesGap block`, async () => {
      const ctrl = makeController();
      const payload = await answerOf(ctrl, decision.handler!);
      expect(payload.seriesGap, decision.route).toEqual(SERIES_GAP);
    });

    it(`${decision.route} answers the seriesAssumption block`, async () => {
      // The other half of what a stored history does not say by itself: how much of
      // it was rebuilt at the quantity held today for want of a dated lot. A caller
      // that restates a 2019 net worth as a fact has no other way of knowing.
      const ctrl = makeController();
      const payload = await answerOf(ctrl, decision.handler!);
      expect(payload.seriesAssumption, decision.route).toEqual(ASSUMPTION);
    });
  }

  it('does not let a total travel without its freshness', async () => {
    // The failure this whole file exists for: a payload that carries `net` (or a
    // per-account value) and nothing that says two of the five lines weigh zero.
    const ctrl = makeController();
    const nw = (await ctrl.netWorth(user)) as { netWorth: { net: string }; pricing?: unknown };
    expect(nw.netWorth.net).toBe('1000.00');
    expect(nw.pricing).toBeDefined();
  });
});
