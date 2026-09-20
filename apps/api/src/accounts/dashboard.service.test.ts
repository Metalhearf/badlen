import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { Decimal } from 'decimal.js';
import { DashboardService } from './dashboard.service';

/**
 * Faux dependencies: the service reads netWorthSnapshot.findMany and the current
 * valuation, nothing else. Values are the `mortgage` shape of the comprehension
 * review: a 240 000 home, a 123 323,87 loan and a current account, so gross and
 * net are two clearly different numbers.
 */
function makeService(snapshots: unknown[], trades: unknown[] = []) {
  const valuation = {
    computeForUser: vi.fn().mockResolvedValue({
      netWorth: { gross: '260500.00', liabilities: '123323.87', net: '137176.13' },
      allocation: [{ assetClass: 'real_estate', valueEur: '240000.00', pct: 92.13 }],
      accounts: [
        {
          id: 'a1',
          type: 'real_estate',
          assetClass: 'real_estate',
          valueEur: '240000.00',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
        {
          id: 'a2',
          type: 'checking',
          assetClass: 'cash',
          valueEur: '20500.00',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
        {
          id: 'a3',
          type: 'loan',
          assetClass: 'real_estate',
          valueEur: '-123323.87',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
        // The securities account the `investissement` band of the `ytd()` history below
        // is made of. The variation cases need it because the lots that may be
        // subtracted from a pot are now read off the very accounts the headline beside
        // the pill was summed from, rather than off a list of types built from the
        // category names: the two answer alike on a real reader and only a fixture can
        // carry a band with no account under it.
        {
          id: 'a4',
          type: 'cto',
          assetClass: 'equities',
          valueEur: '105168.85',
          priceAsOf: null,
          pricedHoldings: 0,
          unpricedHoldings: 0,
        },
      ],
      pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
    }),
  };
  const prisma = {
    netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(snapshots) },
    trade: { findMany: vi.fn().mockResolvedValue(trades) },
  };
  // The per-account decomposition is off unless a screen asks for it, and no test here
  // asks: `build` is called with three arguments throughout, so this collaborator is
  // never reached. Handed in all the same, because a constructor argument left off is a
  // service that works until the day one of these cases turns the flag on.
  return new DashboardService(valuation as never, prisma as never, composition() as never);
}

/**
 * An account-performance service that would answer, if anything asked it.
 *
 * Two questions reach it. `compositionOf` is the per-account decomposition, off unless a
 * screen asks for it. `curveOfCategories` is the days of a filter the stored points cannot
 * be read as a figure for, and no fixture above reaches it: `storedHistoryFits` is asked
 * of the reader's own accounts, and none of these is a share of paper real estate. The
 * last describe of this file is the one that holds such a reader.
 */
const composition = () => ({
  compositionOf: vi.fn().mockResolvedValue(null),
  curveOfCategories: vi.fn().mockResolvedValue([]),
});

/** A dated lot as the service selects it: the day, the direction and the amount. */
const buy = (date: string, amount: string) => ({
  date: new Date(`${date}T00:00:00.000Z`),
  side: 'buy',
  amount: new Decimal(amount),
});
const sell = (date: string, amount: string) => ({ ...buy(date, amount), side: 'sell' });

const snap = (date: string, gross: number, liabilities: number, byCat: Record<string, string>) => ({
  date: new Date(`${date}T00:00:00.000Z`),
  gross: new Decimal(gross),
  liabilities: new Decimal(liabilities),
  net: new Decimal(gross - liabilities),
  breakdown: { byCat },
});

const history = () => [
  snap('2026-02-28', 252000, 128000, { immobilier: '234000.00', courant: '18000.00' }),
  snap('2026-06-30', 258800, 124400, { immobilier: '238800.00', courant: '20000.00' }),
  snap('2026-07-29', 260500, 123323.87, { immobilier: '240000.00', courant: '20500.00' }),
];

describe('DashboardService.build', () => {
  // The net value copied into the gross field of every point makes switching the header
  // to "gross" change the headline to a number the curve underneath never reaches, while
  // the curve does not move a pixel.
  it('serves the stored gross column, not a second copy of the net one', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);

    expect(res.series.map((s) => s.net)).toEqual(['124000', '134400', '137176.13']);
    expect(res.series.map((s) => s.gross)).toEqual(['252000', '258800', '260500']);
    // The headline for each mode is the end of the matching curve.
    expect(res.series[res.series.length - 1]!.gross).toBe(res.netWorth.gross.replace('.00', ''));
  });

  // The other half of the same shape: a change pill computed on the net series whatever
  // the header is showing.
  it('computes one change per curve so the pill matches what is drawn', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);

    expect(res.change).toMatchObject({ startValue: '124000', endValue: '137176.13' });
    expect(res.change!.pct).toBeCloseTo(10.63, 2);
    expect(res.changeGross).toMatchObject({ startValue: '252000', endValue: '260500' });
    expect(res.changeGross!.pct).toBeCloseTo(3.37, 2);
  });

  it('reads a selected category off the breakdown, where gross and net are one number', async () => {
    const res = await makeService(history()).build('user-1', 'all', ['immobilier']);

    expect(res.series.map((s) => s.net)).toEqual(['234000.00', '238800.00', '240000.00']);
    expect(res.series.map((s) => s.gross)).toEqual(['234000.00', '238800.00', '240000.00']);
    // An asset category carries no debt, so its headline has no gap. The columns
    // are now read off the accounts' signs instead of assumed, which lands on the
    // same three numbers here.
    expect(res.netWorth).toEqual({ gross: '240000.00', liabilities: '0.00', net: '240000.00' });
    expect(res.accounts.map((a) => a.id)).toEqual(['a1']);
  });

  it('returns a null change when there is no history yet', async () => {
    const res = await makeService([]).build('user-1', '1y', null);
    expect(res.change).toBeNull();
    expect(res.changeGross).toBeNull();
  });

  // The debt category is the one where "a category holds no debt of its own" stops
  // being true. Its total landing in the gross field makes the gross column read
  // negative while liabilities reads zero. The dashboard's own selector does not
  // offer this category, but the API takes any string, so the columns have to hold
  // up on their own.
  it('puts the debt category in the liabilities column, not in a negative gross', async () => {
    const res = await makeService(history()).build('user-1', 'all', ['passif']);
    expect(res.netWorth).toEqual({
      gross: '0.00',
      liabilities: '123323.87',
      net: '-123323.87',
    });
    expect(res.accounts.map((a) => a.id)).toEqual(['a3']);
  });

  // The reachable half of the same shape: an overdrawn current account is a debt
  // sitting inside an asset category the selector does offer. Reporting the signed sum
  // as the category's gross disagrees with the whole-portfolio gross computed from the
  // very same two accounts.
  it('counts an overdraft as a liability of its category, matching the whole portfolio', async () => {
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '20500.00', liabilities: '500.00', net: '20000.00' },
        allocation: [],
        accounts: [
          {
            id: 'c1',
            type: 'checking',
            assetClass: 'cash',
            valueEur: '20500.00',
            priceAsOf: null,
            pricedHoldings: 0,
            unpricedHoldings: 0,
          },
          {
            id: 'c2',
            type: 'checking',
            assetClass: 'cash',
            valueEur: '-500.00',
            priceAsOf: null,
            pricedHoldings: 0,
            unpricedHoldings: 0,
          },
        ],
        pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
      }),
    };
    const prisma = {
      netWorthSnapshot: { findMany: vi.fn().mockResolvedValue([]) },
      trade: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const svc = new DashboardService(valuation as never, prisma as never, composition() as never);

    const res = await svc.build('user-1', 'all', ['courant']);
    expect(res.netWorth).toEqual({
      gross: '20500.00',
      liabilities: '500.00',
      net: '20000.00',
    });
    // The same three numbers the whole-portfolio valuation reports for these two.
    const whole = await svc.build('user-1', 'all', null);
    expect(res.netWorth).toEqual(whole.netWorth);
  });

  it('reads zero for a category absent from a stored point', async () => {
    const res = await makeService(history()).build('user-1', 'all', ['crypto']);
    // Two decimals because the figure is now summed rather than copied out of the
    // stored map: a set of one is still a set. The reader is unaffected -- the chart
    // reads it as a number and the pill's own `startValue` still prints `0` -- and the
    // stored values are themselves written to two decimals, so no other point moves.
    expect(res.series.map((s) => s.net)).toEqual(['0.00', '0.00', '0.00']);
    expect(res.netWorth).toEqual({ gross: '0.00', liabilities: '0.00', net: '0.00' });
    expect(res.change).toMatchObject({ startValue: '0', endValue: '0', abs: '0', pct: 0 });
  });
});

/**
 * A real book, and what a variation blind to the flows makes of it. The invested bucket
 * is worth 82 089,30 on 1 January and 105 168,85 on 6 August, with 5 008,64 paid into it
 * on 5 February and 5 001,48 on 20 May. Counted as a plain difference the card reads
 * +23 079,55 and +28 %, which is the reader's own two transfers presented as a
 * performance.
 */
describe('DashboardService: la variation ne compte pas les versements du lecteur', () => {
  const ytd = () => [
    snap('2026-01-01', 166754.95, 0, { investissement: '82089.30', courant: '45953.73' }),
    snap('2026-05-20', 180000.0, 0, { investissement: '95000.00', courant: '47000.00' }),
    snap('2026-08-06', 190960.47, 0, { investissement: '105168.85', courant: '49638.00' }),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-06T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('retire les achats de la periode du gain affiche sur les actions', async () => {
    const svc = makeService(ytd(), [buy('2026-02-05', '5008.64'), buy('2026-05-20', '5001.48')]);
    const res = await svc.build('user-1', 'ytd', ['investissement']);

    expect(res.change!.contributions).toBe('10010.12');
    // 105 168,85 - 82 089,30 - 10 010,12, and not the 23 079,55 that was on screen.
    expect(res.change!.abs).toBe('13069.43');
    // Modified Dietz over the capital really at work: 82 089,30 + 5 008,64 x 182/217
    // + 5 001,48 x 78/217 = 88 087,86. Not the 28,1 % an unweighted denominator gives.
    expect(res.change!.pct).toBeCloseTo(14.8368, 4);
    // The gross curve of a category is the same number, so it gets the same answer.
    expect(res.changeGross!.abs).toBe('13069.43');
  });

  it('lit les lots des seuls comptes de la categorie demandee', async () => {
    const svc = makeService(ytd(), []);
    await svc.build('user-1', 'ytd', ['investissement']);
    const where = (svc as unknown as { prisma: { trade: { findMany: Mock } } }).prisma.trade
      .findMany.mock.calls[0]![0].where;
    expect(where.userId).toBe('user-1');
    // The accounts themselves, which are the ones the headline was summed from, and not
    // a list of types derived a second time from the category names. A type list answers
    // "which category" through `ACCOUNT_CATEGORY`, the coarse of the two groupings, and a
    // second derivation of a membership rule is a second place for it to be wrong.
    expect(where.accountId.in).toEqual(['a4']);
  });

  // A whole net worth is not asked for its lots at all: the cash a buy takes out of a
  // current account the same reader is tracking is already in the figure, so counting
  // the buy again would subtract the same transfer twice. The household savings that
  // did come in from outside carry no date anywhere in this product; the performance
  // page is where that split is named.
  it('ne retranche rien du patrimoine entier, ou l achat est un virement interne', async () => {
    const svc = makeService(ytd(), [buy('2026-02-05', '5008.64')]);
    const res = await svc.build('user-1', 'ytd', null);

    expect(res.change!.contributions).toBe('0');
    expect(res.change!.abs).toBe('24205.52');
    expect(
      (svc as unknown as { prisma: { trade: { findMany: Mock } } }).prisma.trade.findMany,
    ).not.toHaveBeenCalled();
  });

  // With no flow at all, Dietz is the plain variation: a category nothing was paid into
  // reads exactly what it read before.
  it('laisse une categorie sans mouvement exactement ou elle etait', async () => {
    const res = await makeService(ytd(), []).build('user-1', 'ytd', ['investissement']);
    expect(res.change!.contributions).toBe('0');
    expect(res.change!.abs).toBe('23079.55');
    expect(res.change!.pct).toBeCloseTo(28.1152, 4);
  });

  // A sale is money out, so the market made more than the value shows, not less.
  it('compte une vente avec le signe oppose', async () => {
    const res = await makeService(ytd(), [sell('2026-05-20', '3000.00')]).build('user-1', 'ytd', [
      'investissement',
    ]);
    expect(res.change!.contributions).toBe('-3000');
    expect(res.change!.abs).toBe('26079.55');
  });
});

/**
 * The second reading of the same curve: each drawn point taken apart into the asset
 * categories it is made of, so the front can stack them to the figure above.
 */
describe('DashboardService.build: la decomposition par categorie', () => {
  it('donne a chaque point dessine ce dont il est fait, et la somme est le brut', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);

    expect(res.stackCategories).toEqual(['courant', 'immobilier']);
    for (const point of res.series) {
      const bands = Object.values(point.byCat!).reduce((acc, v) => acc + Number(v), 0);
      expect(bands.toFixed(2)).toBe(Number(point.gross).toFixed(2));
    }
  });

  // The gap between the top of the stack and the net line is the debts, and it is the
  // one place a liability shows up on a chart of what is owned.
  it('laisse les dettes hors des bandes, comme l ecart entre la pile et la ligne', async () => {
    const res = await makeService(history()).build('user-1', 'all', null);
    const last = res.series[res.series.length - 1]!;

    expect(Object.keys(last.byCat!)).not.toContain('passif');
    const bands = Object.values(last.byCat!).reduce((acc, v) => acc + Number(v), 0);
    expect((bands - Number(last.net)).toFixed(2)).toBe('123323.87');
  });

  // A curve already filtered to one category has nothing to be taken apart into, and
  // the header reads this null as "do not offer the control at all".
  it('ne propose aucune decomposition d une courbe deja filtree sur une categorie', async () => {
    const res = await makeService(history()).build('user-1', 'all', ['immobilier']);

    expect(res.stackCategories).toBeNull();
    expect(res.series.every((s) => s.byCat === undefined)).toBe(true);
  });

  // Payload, not correctness: the whole history is thousands of points and only the
  // drawn ones are ever stacked.
  it('ne porte la decomposition que sur les points de la fenetre affichee', async () => {
    const res = await makeService(history()).build('user-1', '3m', null);

    expect(res.series.length).toBeLessThan(history().length);
    expect(res.series.every((s) => s.byCat !== undefined)).toBe(true);
  });
});

/**
 * The filter with more than one box ticked. What has to be true of it is not the
 * drawing -- the stack was already there -- but the arithmetic under it: the curve is
 * the sum of what was ticked, the pill describes that curve and not the wealth around
 * it, and the bands add back up to the figure on top.
 */
describe('DashboardService.build: plusieurs categories a la fois', () => {
  it('trace la somme des categories cochees, et rien d autre', async () => {
    const svc = makeService(history());
    const pair = await svc.build('user-1', 'all', ['courant', 'immobilier']);
    const courant = await svc.build('user-1', 'all', ['courant']);
    const immobilier = await svc.build('user-1', 'all', ['immobilier']);

    // Point by point, the sum of the two curves drawn on their own.
    expect(pair.series.map((s) => s.net)).toEqual(
      courant.series.map((s, i) => (Number(s.net) + Number(immobilier.series[i]!.net)).toFixed(2)),
    );
    // And on this book those two categories are every asset there is, so the pair is
    // the whole gross curve: a filter that adds up to everything draws everything.
    expect(pair.series.map((s) => s.gross)).toEqual(['252000.00', '258800.00', '260500.00']);
  });

  it('decoupe le sous-ensemble en ses categories, et les bandes refont le brut', async () => {
    const res = await makeService(history()).build('user-1', 'all', ['courant', 'immobilier']);

    expect(res.stackCategories).toEqual(['courant', 'immobilier']);
    for (const point of res.series) {
      const bands = Object.values(point.byCat!).reduce((acc, v) => acc + Number(v), 0);
      expect(bands.toFixed(2)).toBe(Number(point.gross).toFixed(2));
    }
  });

  // A category with nothing under it is a band nobody can see, so it is not offered
  // even when the reader ticked it -- and with one band left there is nothing to take
  // apart, which is the null the header reads as "do not offer the control".
  it('ne propose pas de decomposition quand une seule categorie cochee porte quelque chose', async () => {
    const res = await makeService(history()).build('user-1', 'all', ['courant', 'crypto']);

    expect(res.stackCategories).toBeNull();
    expect(res.series.every((s) => s.byCat === undefined)).toBe(true);
    // The curve is still the sum: crypto is worth zero here, not missing.
    expect(res.series.map((s) => s.net)).toEqual(['18000.00', '20000.00', '20500.00']);
  });

  it('borne la pastille, le titre et les comptes au sous-ensemble', async () => {
    const res = await makeService(history()).build('user-1', 'all', ['courant', 'immobilier']);

    // The pill is measured on the curve that is drawn, both ends of it.
    expect(res.change).toMatchObject({ startValue: '252000', endValue: '260500' });
    expect(res.change!.pct).toBeCloseTo(3.373, 3);
    expect(res.netWorth).toEqual({
      gross: '260500.00',
      liabilities: '0.00',
      net: '260500.00',
    });
    expect(res.accounts.map((a) => a.id)).toEqual(['a1', 'a2']);
  });

  // The one place gross and net say different things about a set, and the reason the
  // two are summed apart: a debt is the gap between them, never a smaller asset.
  it('separe le brut du net quand une dette est dans le lot', async () => {
    const withDebt = [
      snap('2026-07-29', 260500, 123323.87, {
        immobilier: '240000.00',
        courant: '20500.00',
        passif: '-123323.87',
      }),
    ];
    const res = await makeService(withDebt).build('user-1', 'all', ['courant', 'passif']);

    expect(res.series[0]!.gross).toBe('20500.00');
    expect(res.series[0]!.net).toBe('-102823.87');
    // And the headline read off the accounts agrees with the curve's own two ends.
    expect(res.netWorth).toEqual({
      gross: '20500.00',
      liabilities: '123323.87',
      net: '-102823.87',
    });
  });
});

/**
 * The pot, and what may be subtracted from its variation. `categoryRecordsDatedFlows`
 * refuses to mix dated flows with typed balances inside one category; a set of
 * categories is one pot for the same reason, and this is that rule applied to it.
 */
describe('DashboardService: un lot melange ne retranche aucun versement', () => {
  const mixed = () => [
    snap('2026-01-01', 100000, 0, { livret: '30000.00', crypto: '10000.00' }),
    snap('2026-08-06', 130000, 0, { livret: '35000.00', crypto: '20000.00' }),
  ];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-06T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  // Livrets with Crypto is the pair the reader asked for. Subtracting the coins bought
  // and none of the savings paid in would leave a figure labelled "hors vos versements"
  // that only half is.
  it('ne demande meme pas les lots quand un livret est dans le lot', async () => {
    const svc = makeService(mixed(), [buy('2026-03-01', '4000.00')]);
    const res = await svc.build('user-1', 'ytd', ['crypto', 'livret']);

    expect(res.flowsKnown).toBe(false);
    expect(res.change!.contributions).toBe('0');
    // 55 000 - 40 000, the plain move of the value, versements included.
    expect(res.change!.abs).toBe('15000');
    expect(
      (svc as unknown as { prisma: { trade: { findMany: Mock } } }).prisma.trade.findMany,
    ).not.toHaveBeenCalled();
  });

  // Two categories that both date their movements are a pot the product can talk about,
  // and the lots of both are what it talks about it with.
  it('retranche les versements quand toutes les categories du lot les datent', async () => {
    const svc = makeService(mixed(), [buy('2026-03-01', '4000.00')]);
    const res = await svc.build('user-1', 'ytd', ['crypto', 'investissement']);

    expect(res.flowsKnown).toBe(true);
    expect(res.change!.contributions).toBe('4000');
    const where = (svc as unknown as { prisma: { trade: { findMany: Mock } } }).prisma.trade
      .findMany.mock.calls[0]![0].where;
    // Scoped to the accounts of the pot, which on this fixture is the one securities
    // account: the reader holds no wallet, so the crypto half of the pot contributes no
    // account and therefore no lot. That is the whole change of shape here -- the query
    // names the accounts the headline was summed from instead of every type the two
    // category names cover, so a category the reader has nothing under adds nothing.
    expect(where.accountId.in).toEqual(['a4']);
  });

  // The whole wealth is not a pot with an edge: its transfers are internal and already
  // netted out, which is why nothing is subtracted there either -- and why the card
  // says nothing about it. See `contributions`.
  it('laisse le patrimoine entier hors de cette question', async () => {
    const res = await makeService(mixed(), []).build('user-1', 'ytd', null);
    expect(res.flowsKnown).toBe(false);
    expect(res.categories).toBeNull();
  });
});

/**
 * The second decomposition of the same drawn points: not the asset categories a whole
 * wealth stacks into, but the accounts filed under the categories on screen.
 *
 * It is off unless a screen asks, and the two halves of that are what this block holds
 * to: the walk it costs is never paid by a caller who did not ask, and the bands sit on
 * exactly the days the curve is drawn on when one did. A band under a point the curve
 * does not draw is a band the reader cannot see; a point without one, in a stack, is a
 * hole.
 */
describe('DashboardService.build, la composition par compte', () => {
  const bands = [
    {
      key: 'acc-1',
      name: 'Livret A',
      institution: 'Banque du Toucan',
      accounts: 1,
      archived: false,
      staleFrom: null,
    },
    {
      key: 'acc-2',
      name: 'PEL',
      institution: 'Banque du Martinet',
      accounts: 1,
      archived: true,
      staleFrom: '2026-06-30',
    },
  ];

  /** The same service, with a composition service that answers and can be inspected. */
  function withComposition(byDate: Record<string, Record<string, string>>) {
    const svc = makeService(history());
    const answer = { bands, byDate };
    const spy = vi.fn().mockResolvedValue(answer);
    (svc as unknown as { performance: { compositionOf: Mock } }).performance.compositionOf = spy;
    return { svc, spy };
  }

  it('ne demande rien et ne rend rien quand aucun ecran ne le demande', async () => {
    const { svc, spy } = withComposition({});

    const res = await svc.build('user-1', 'all', ['courant']);

    expect(res.stackAccounts).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    // And not a byte of it on the points: the wealth curve of the dashboard draws this
    // very payload and has no use for it.
    expect(res.series.every((s) => !('byAccount' in s))).toBe(true);
  });

  it('interroge la composition sur exactement les jours dessines', async () => {
    const { svc, spy } = withComposition({});

    await svc.build('user-1', 'all', ['courant'], true);

    // The three stored points of `history()`, in the order they are drawn in. Not the
    // valuer's own grid and not the whole history: a band belongs under a point.
    expect(spy).toHaveBeenCalledWith(
      'user-1',
      ['courant'],
      ['2026-02-28', '2026-06-30', '2026-07-29'],
    );
  });

  it('pose une bande sous chaque point dessine, et les bandes dans la reponse', async () => {
    const { svc } = withComposition({
      '2026-02-28': { 'acc-1': '18000.00' },
      '2026-06-30': { 'acc-1': '18500.00', 'acc-2': '1500.00' },
      '2026-07-29': { 'acc-1': '19000.00', 'acc-2': '1500.00' },
    });

    const res = await svc.build('user-1', 'all', ['courant'], true);

    expect(res.stackAccounts).toEqual(bands);
    expect(res.series.map((s) => s.byAccount)).toEqual([
      { 'acc-1': '18000.00' },
      { 'acc-1': '18500.00', 'acc-2': '1500.00' },
      { 'acc-1': '19000.00', 'acc-2': '1500.00' },
    ]);
  });

  it('donne un objet vide, jamais un trou, au point que la composition ne nomme pas', async () => {
    // A stack reads a missing key as a zero and a missing row as nothing at all: the
    // second would leave the bands undefined on that date and recharts drawing from the
    // point before it. So a day the answer says nothing about is an empty day.
    const { svc } = withComposition({ '2026-06-30': { 'acc-1': '18500.00' } });

    const res = await svc.build('user-1', 'all', ['courant'], true);

    expect(res.series.map((s) => s.byAccount)).toEqual([{}, { 'acc-1': '18500.00' }, {}]);
  });

  it('laisse le patrimoine entier hors de cette decomposition', async () => {
    const { svc, spy } = withComposition({});

    // Fourteen accounts across eight categories is not a composition anybody asked for,
    // and the wealth curve already comes apart by category without a walk.
    const res = await svc.build('user-1', 'all', null, true);

    expect(res.stackAccounts).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

/**
 * Whether the bands really add up to the curve they decompose, and the three thresholds
 * that decide when the answer is worth a sentence.
 *
 * The bands are a walk over balances and prices; the curve is a stored sum whose breakdown
 * stops at the category. So they can part company, and a stack that does not total the
 * figure drawn over it is the one thing this reading may not do in silence. What it also
 * may not do is cry wolf: a rounding of a few cents, or three weeks of a nine-year history
 * left resting on a superseded balance, is not a reason to distrust the drawing -- and
 * neither is one point out of the two a 24h window draws.
 */
describe('DashboardService.build, when the bands do not land on the curve', () => {
  const DAY = 86_400_000;

  /** `n` drawn points of one category, every one of them worth 20 000. */
  function curve(n: number) {
    const end = Date.UTC(2026, 6, 29);
    return Array.from({ length: n }, (_, i) =>
      snap(new Date(end - (n - 1 - i) * DAY).toISOString().slice(0, 10), 20000, 0, {
        courant: '20000.00',
      }),
    );
  }

  /** One band under each of those points, worth whatever `valueAt` says on that day. */
  function bands(points: ReturnType<typeof curve>, valueAt: (i: number) => string) {
    const byDate: Record<string, Record<string, string>> = {};
    points.forEach((p, i) => {
      byDate[p.date.toISOString().slice(0, 10)] = { a: valueAt(i) };
    });
    return byDate;
  }

  function withBands(byDate: Record<string, Record<string, string>>, snapshots = history()) {
    const svc = makeService(snapshots);
    (svc as unknown as { performance: { compositionOf: Mock } }).performance.compositionOf = vi
      .fn()
      .mockResolvedValue({ bands: [], byDate });
    return svc;
  }

  /** The reading the category page makes: the curve of `courant`, decomposed. */
  const read = (points: ReturnType<typeof curve>, valueAt: (i: number) => string) =>
    withBands(bands(points, valueAt), points).build('user-1', 'all', ['courant'], true);

  it('stays silent when the bands land on the curve', async () => {
    const res = await read(curve(12), () => '20000.00');

    expect(res.stackMismatch).toBeNull();
  });

  it('stays silent on a few cents, which is a rounding and not a disagreement', async () => {
    const res = await read(curve(12), (i) => (i % 2 === 0 ? '19999.98' : '20000.03'));

    expect(res.stackMismatch).toBeNull();
  });

  /**
   * Both halves in one test, or the change reads as a raised threshold: a tenth is only a
   * proportion once there are ten points to take it of, and a window that has them still
   * speaks on the ratio it always did.
   */
  it('reads half of a two-point window as no ratio, and half of a twenty-point one as one', async () => {
    const short = curve(2);
    const long = curve(20);
    const firstHalfMissing = (n: number) => (i: number) => (i < n / 2 ? '0.00' : '20000.00');

    const onShort = await read(short, firstHalfMissing(2));
    const onLong = await read(long, firstHalfMissing(20));

    expect(onShort.stackMismatch).toBeNull();
    expect(onLong.stackMismatch).toEqual({ points: 10, of: 20, worstEur: '20000.00' });
  });

  /**
   * The cost, taken knowingly: those same days sit in the wider windows, which do have a
   * ratio to take and do speak.
   */
  it('stays silent on a short window even when every one of its points disagrees', async () => {
    const res = await read(curve(8), () => '0.00');

    expect(res.stackMismatch).toBeNull();
  });

  it('keeps the tenth on a window long enough to take one', async () => {
    const twoOfTwenty = await read(curve(20), (i) => (i < 2 ? '0.00' : '20000.00'));
    const threeOfTwenty = await read(curve(20), (i) => (i < 3 ? '0.00' : '20000.00'));

    expect(twoOfTwenty.stackMismatch).toBeNull();
    expect(threeOfTwenty.stackMismatch).toMatchObject({ points: 3, of: 20 });
  });

  it('says the gap and its reach when the decomposition does not cover the curve', async () => {
    // The measured shape of the seeded savings category: the accounts carry nothing over
    // the stretch the modelled curve rises on, so the bands are zero under a curve that
    // says the reader owned something.
    const res = await read(curve(20), (i) => (i < 13 ? '0.00' : '20000.00'));

    expect(res.stackMismatch).toEqual({ points: 13, of: 20, worstEur: '20000.00' });
  });

  it('says nothing at all when the composition was not asked for', async () => {
    const points = curve(20);
    const res = await withBands(
      bands(points, () => '0.00'),
      points,
    ).build('user-1', 'all', ['courant']);

    expect(res.stackMismatch).toBeNull();
  });
});

/**
 * The reader who holds a share of paper real estate, and the two figures that share is in
 * the wrong one of.
 *
 * `ACCOUNT_CATEGORY` answers "which category" from the type alone, so it files such a
 * share with the walls; `accountCategoryOf` tells them apart, and that is what the wealth
 * screen's own list already uses. `GET /dashboard` consulted the first, `papier` is not
 * among its values, and the unknown category fell back to the whole wealth: on 7 September
 * 2026 the Pierre-papier screen drew a Performance card reading 234 000 to 247 000 EUR and
 * "+20 995,17 EUR de variation" for one SCPI worth a fiftieth of that.
 *
 * Two answers have to change together, and this is where they are told apart from each
 * other. Which accounts the category holds today is `accountCategoryOf`, here. What it was
 * worth on a past day cannot be read off the stored points at all -- their `byCat` has no
 * `papier` key and their `immobilier` key is the walls plus that very share -- so those
 * days are valued by the collaborator, whose own answer is what the curve serves.
 * `category-regrouping.live.test.ts` is the same pair against a real database, with real
 * balances behind the valued curve.
 */
describe('DashboardService.build: une part de pierre-papier n est pas un mur', () => {
  const accounts = [
    {
      id: 'walls',
      type: 'real_estate',
      realEstateKind: 'locatif',
      assetClass: 'real_estate',
      valueEur: '220000.00',
      priceAsOf: null,
      pricedHoldings: 0,
      unpricedHoldings: 0,
    },
    {
      id: 'paper',
      type: 'real_estate',
      realEstateKind: 'scpi',
      assetClass: 'real_estate',
      valueEur: '7000.00',
      priceAsOf: null,
      pricedHoldings: 0,
      unpricedHoldings: 0,
    },
    {
      id: 'livret',
      type: 'savings',
      realEstateKind: null,
      assetClass: 'cash',
      valueEur: '12000.00',
      priceAsOf: null,
      pricedHoldings: 0,
      unpricedHoldings: 0,
    },
  ];

  /* Written the way this product writes a point: the shares are inside `immobilier`,
     because that is the grouping the history was recorded under and it is not rewritten. */
  const stored = () => [
    snap('2026-01-01', 239000, 0, { immobilier: '227000.00', livret: '12000.00' }),
  ];

  /** What the valuer answers for the days a regrouped filter is drawn on. */
  const valuedCurve = [{ date: '2026-01-01', gross: '7000.00', net: '7000.00', incomplete: false }];

  function makeMixed(curve = valuedCurve) {
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '239000.00', liabilities: '0.00', net: '239000.00' },
        allocation: [],
        accounts,
        pricing: { pricedHoldings: 0, unpricedHoldings: 0, asOf: null },
      }),
    };
    const prisma = {
      netWorthSnapshot: { findMany: vi.fn().mockResolvedValue(stored()) },
      trade: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const performance = {
      compositionOf: vi.fn().mockResolvedValue(null),
      curveOfCategories: vi.fn().mockResolvedValue(curve),
    };
    const service = new DashboardService(valuation as never, prisma as never, performance as never);
    return { service, performance };
  }

  it('rend la categorie du lecteur et non tout son patrimoine', async () => {
    const { service } = makeMixed();
    const papier = await service.build('user-1', 'all', ['papier']);
    const everything = await service.build('user-1', 'all', null);

    // The condition: the two answered the same thing, to the cent.
    expect(papier.netWorth.net).not.toBe(everything.netWorth.net);
    expect(papier.series.map((s) => s.net)).not.toEqual(everything.series.map((s) => s.net));

    expect(papier.accounts.map((a) => a.id)).toEqual(['paper']);
    expect(papier.netWorth).toEqual({ gross: '7000.00', liabilities: '0.00', net: '7000.00' });
  });

  it('value les jours au lieu de les lire, la ou les points stockes disent autre chose', async () => {
    const { service, performance } = makeMixed();
    const papier = await service.build('user-1', 'all', ['papier']);

    // Read off the stored breakdown this would be a flat zero: `byCat` has never carried
    // the key. The days are asked of the valuer, on exactly the days of the history, and
    // its answer is what the curve is.
    expect(performance.curveOfCategories).toHaveBeenCalledWith(
      'user-1',
      ['papier'],
      ['2026-01-01'],
    );
    expect(papier.series).toEqual(valuedCurve);
    // And no category decomposition is offered over it: the stored bands are not the
    // parts of this curve, so a stack of them would not add up to the figure above it.
    expect(papier.stackCategories).toBeNull();
  });

  it('sort la part des murs, dont la courbe est valuee elle aussi', async () => {
    const walls = [{ date: '2026-01-01', gross: '220000.00', net: '220000.00', incomplete: false }];
    const { service, performance } = makeMixed(walls);
    const res = await service.build('user-1', 'all', ['immobilier']);

    expect(res.accounts.map((a) => a.id)).toEqual(['walls']);
    expect(res.netWorth.net).toBe('220000.00');
    // The stored point says 227 000 for this word, which is the walls plus the share the
    // reader clicked away from the walls to look at. Carving the share out changes what
    // both words denote, so both are valued.
    expect(performance.curveOfCategories).toHaveBeenCalled();
    expect(res.series).toEqual(walls);
  });

  it('laisse toute autre categorie sur les points stockes, sans rien valuer', async () => {
    const { service, performance } = makeMixed();
    const livret = await service.build('user-1', 'all', ['livret']);

    // The share is in neither of the words asked for, so the stored breakdown answers
    // exactly as it always has. Valuing it again would be a second arithmetic for one
    // curve, which is what this application refuses everywhere else.
    expect(performance.curveOfCategories).not.toHaveBeenCalled();
    expect(livret.series.map((s) => s.net)).toEqual(['12000.00']);
    expect(livret.netWorth.net).toBe('12000.00');
  });

  it('laisse le patrimoine entier lu sur ses points, parts comptees avec les murs', async () => {
    const { service, performance } = makeMixed();
    const everything = await service.build('user-1', 'all', null);

    expect(performance.curveOfCategories).not.toHaveBeenCalled();
    expect(everything.series[0]!.net).toBe('239000');
    // The net-worth stack keeps counting the shares with the walls, which is what
    // `accountCategoryOf` asks for: a band re-split inside the history would appear on
    // the day of a deployment rather than on the day of a purchase.
    expect(everything.series[0]!.byCat).toEqual({
      immobilier: '227000.00',
      livret: '12000.00',
    });
  });
});
