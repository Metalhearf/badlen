import { describe, it, expect, vi } from 'vitest';
import { Decimal } from 'decimal.js';
import { cushionBand } from '@badlen/shared';
import { RecommendationsService } from './recommendations.service';
import { RecommendationsController } from './recommendations.controller';
import { runWithLocale } from '../common/request-locale';
import type { AuthUser } from '../auth/decorators';

/**
 * The cushion row this reader has stated, if any: one account, what a month costs, and how
 * many of those months they asked to hold. The last is what the card measures them
 * against, so a fixture leaving it out states no target at all.
 */
type Cushion = {
  accountIds: string[];
  monthlyExpenses: Decimal | null;
  monthsCovered: number | null;
} | null;

/**
 * Builds the service with faked ValuationService, PositionsService and Prisma.
 * Trade dates are generated relative to now so the "last 12 months" window stays
 * valid over time.
 */
function makeService(cushion: Cushion = null) {
  const now = new Date();
  // Seven distinct recent months of buys -> "regular" investing.
  const buys = Array.from({ length: 7 }, (_, i) => ({
    date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)),
  }));

  const userVal = {
    netWorth: { gross: '100000', liabilities: '0', net: '100000' },
    allocation: [
      { assetClass: 'equities', valueEur: '65000', pct: 65 },
      { assetClass: 'cash', valueEur: '30000', pct: 30 },
      { assetClass: 'crypto', valueEur: '5000', pct: 5 },
    ],
    accounts: [
      {
        id: 'pea-1',
        name: 'PEA',
        type: 'pea',
        institution: null,
        assetClass: 'equities',
        valueEur: '65000.00',
        gainAbs: null,
        gainPct: null,
        costBasis: null,
        archived: false,
        contributionsEur: null,
        openedAt: '2015-01-01', // well past the 5-year PEA threshold
      },
      {
        id: 'btc-1',
        name: 'BTC',
        type: 'crypto_wallet',
        institution: null,
        assetClass: 'crypto',
        valueEur: '5000.00',
        gainAbs: null,
        gainPct: null,
        costBasis: null,
        archived: false,
        contributionsEur: null,
        openedAt: null,
      },
    ],
  };

  // The fees of the invested lines come off these rows, where PositionsService has already
  // decided which source answers each line: its dated lots' fees when it carries a lot, the
  // amount typed on it otherwise. Reading the Holding column here instead would name a
  // third total beside the fees page and the performance card.
  const posVal = {
    summary: { unrealized: 0, realized: 0, total: 0 },
    positions: [
      {
        name: 'Mappemonde Actions',
        weight: 70,
        accountId: 'pea-1',
        accountType: 'pea',
        kind: 'etf',
        value: 65000,
        ter: null,
        feesTotal: 500,
      },
      {
        name: 'Bitcoin',
        weight: 30,
        accountId: 'btc-1',
        accountType: 'crypto_wallet',
        kind: 'crypto',
        value: 5000,
        ter: null,
        feesTotal: 80,
      },
    ],
  };

  const prisma = {
    trade: { findMany: vi.fn().mockResolvedValue(buys) },
    // 24000 total over the window -> 2000/month. Cash 30000 covers ~15 months.
    //
    // A whole row rather than an amount on its own: what a month costs is read through
    // `countedTransactions`, which pairs the legs of a transfer between the reader's own
    // accounts before counting anything, so it reads the label, the date and the account
    // as well. A single non-transfer outflow is what this fixture means, and it has to
    // look like one. The category tree comes back empty for the same reason: that reader
    // has filed nothing, and the exclusion asks for the tree whether or not they have.
    transaction: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'tx-1',
          accountId: 'courant-1',
          date: new Date(),
          amount: new Decimal('-24000'),
          label: 'Dépenses de l’année',
          categoryId: null,
        },
      ]),
      findFirst: vi.fn().mockResolvedValue({ date: new Date('2020-01-01') }),
    },
    category: { findMany: vi.fn().mockResolvedValue([]) },
    goal: { findFirst: vi.fn().mockResolvedValue(cushion) },
  };
  const valuation = { computeForUser: vi.fn().mockResolvedValue(userVal) };
  const positions = { computeForUser: vi.fn().mockResolvedValue(posVal) };

  const svc = new RecommendationsService(prisma as never, valuation as never, positions as never);
  // The positions fake travels back out so a test can assert against what went in rather
  // than against a figure copied out of it.
  return { svc, posVal };
}

describe('RecommendationsService.build', () => {
  it('flags concentration, orders worst-first and scores the portfolio', async () => {
    const { svc } = makeService();
    const res = await svc.build('user-1');

    const byId = Object.fromEntries(res.recommendations.map((r) => [r.id, r]));

    // Concentration: top line 70% -> warning with a French-formatted metric.
    expect(byId['diversification']?.severity).toBe('warning');
    expect(byId['diversification']?.metric).toBe('70,0\u202f%');

    // Liquidity: 30000 cash / 2000 monthly ~= 15 months. Above the course's "3 to 9
    // months" range, so the same band the goals page paints for it: ample, and said as an
    // observation rather than as a problem. A ceiling of 18 months here comes from none
    // of the course's three ranges and clears the top of the widest, which gives one
    // reserve two verdicts on two screens.
    expect(byId['liquidity']?.severity).toBe('info');

    // Regularity: 7 of the last 12 months -> good.
    expect(byId['regularity']?.severity).toBe('good');
    expect(byId['regularity']?.metric).toBe('7/12 mois');

    // Crypto at exactly 5% of assets -> notable (info).
    expect(byId['crypto']?.severity).toBe('info');

    // Matured PEA -> good tax card keyed by account id. Its gains really do leave income
    // tax behind, so this is the wrapper that keeps the word "exonérés"; the assurance-vie
    // gets the other sentence, further down this file.
    expect(byId['tax-pea-1']?.severity).toBe('good');
    expect(byId['tax-pea-1']?.detail).toContain("exonérés d'impôt sur le revenu");
    expect(byId['tax-pea-1']?.detail).toContain('prélèvements sociaux de 18,6\u202f%');

    // Fees card present (informational, no severity gate), and made of the invested lines
    // alone: the 500 of the PEA line, not the 80 the coin carries. A card that summed both
    // would put a crypto fee in the cost of the invested book.
    expect(byId['fees']).toBeDefined();
    expect(byId['fees']!.metric?.replace(/\s/g, ' ')).toBe('500,00 €');

    // Worst-first ordering: the first card is the warning.
    expect(res.recommendations[0]!.severity).toBe('warning');

    // Score = mean of applied dimension healths (0.35,0.7,1,0.8,1) * 100 = 77. The 0.7 is
    // the liquidity above: an ample reserve is an observation, not a full mark.
    expect(res.score).toBe(77);
  });

  it('writes the same cards in English, with English punctuation', async () => {
    const { svc } = makeService();
    const res = await svc.build('user-1', 'en');
    const byId = Object.fromEntries(res.recommendations.map((r) => [r.id, r]));

    expect(byId['diversification']?.title).toBe('High concentration');
    expect(byId['diversification']?.metric).toBe('70.0%');
    expect(byId['regularity']?.metric).toBe('7/12 months');
    expect(byId['tax-pea-1']?.title).toBe('PEA is tax-mature');
    // The severities and the score are language-independent. 77 and not the 83 of before
    // the bands were shared: fifteen months of reserve is an observation now, which is
    // worth 0.7 of health rather than a full mark.
    expect(byId['diversification']?.severity).toBe('warning');
    expect(res.score).toBe(77);
  });

  it('phrases every card it can produce in both languages', async () => {
    const { svc } = makeService();
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);

    expect(en.recommendations.map((r) => r.id)).toEqual(fr.recommendations.map((r) => r.id));
    for (const [i, card] of en.recommendations.entries()) {
      const other = fr.recommendations[i]!;
      expect(card.title, `title of ${card.id}`).not.toBe('');
      expect(card.detail, `detail of ${card.id}`).not.toBe('');
      // A card left untranslated would read identically in both languages. PEA
      // keeps its French name, so only the detail sentence is compared.
      expect(card.detail, `detail of ${card.id} is untranslated`).not.toBe(other.detail);
    }
  });

  /**
   * The regularity window, held to the twelve months the card names.
   *
   * `ofMonths` writes the count over a hard-coded 12, and both detail sentences say
   * "des 12 derniers mois", so any month the filter lets through beyond the twelfth
   * comes out as a fraction greater than one. Buys are placed on the first of each
   * month back from today, one per month, so the count is exactly the number of
   * months the window admits.
   */
  function withMonthlyBuys(monthsBack: number) {
    const now = new Date();
    const buys = Array.from({ length: monthsBack }, (_, i) => ({
      date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)),
    }));
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue(buys) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
      goal: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '0', liabilities: '0', net: '0' },
        allocation: [],
        accounts: [],
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    return new RecommendationsService(prisma as never, valuation as never, positions as never);
  }

  async function monthsCounted(monthsBack: number): Promise<string | null> {
    const res = await withMonthlyBuys(monthsBack).build('user-1');
    return res.recommendations.find((r) => r.id === 'regularity')?.metric ?? null;
  }

  it('counts twelve calendar months of buys, never a thirteenth', async () => {
    // Twelve monthly buys fill the window exactly.
    expect(await monthsCounted(12)).toBe('12/12 mois');
    // A thirteenth, and a twenty-fourth, are outside it: the count stays at twelve.
    // Before the window was fixed these answered '13/12 mois' and '24/12 mois'.
    expect(await monthsCounted(13)).toBe('12/12 mois');
    expect(await monthsCounted(24)).toBe('12/12 mois');
    // And the window is not tighter than it says either: eleven months back is still in.
    expect(await monthsCounted(11)).toBe('11/12 mois');
  });

  /**
   * The concentration card is the figure the positions screen printed under
   * "Diversification", and this is what says so.
   *
   * That screen drew one card holding the name of the heaviest line and its weight, read
   * off `PositionsService`'s own `weight`, which is `value / total * 100`, so the
   * heaviest by value and the heaviest by weight are the same row. This card reads the
   * same field of the same row of the same answer, and it says more with it: three bands
   * instead of one sentence, and a share of the health score. The card was therefore
   * dropped when `/positions` was retired rather than moved, and this test is the claim
   * behind that: the day this metric stops being the top line's weight, the figure the
   * reader was told is "written elsewhere" has stopped being written anywhere.
   *
   * Derived from the fake rather than written out, which is the whole point: a hardcoded
   * `'70,0 %'` (the assertion above, which checks the formatting) would still pass if the
   * service started reading some other line.
   */
  it('reads the concentration off the heaviest line, which is what /positions printed', async () => {
    const { svc, posVal } = makeService();
    const res = await svc.build('user-1');

    const heaviest = [...posVal.positions].sort((a, b) => b.weight - a.weight)[0]!;
    const card = res.recommendations.find((r) => r.id === 'diversification');
    expect(card?.metric).toBe(`${heaviest.weight.toFixed(1).replace('.', ',')}\u202f%`);
    expect(card?.detail).toContain(heaviest.name);
  });

  /**
   * The share is rounded once, here, and never twice.
   *
   * With `PositionsService` rounding `weight` to two decimals before serving it and this
   * card formatting it to one, a line really worth 60.349 % of the book becomes 60.35 and
   * 60.35 becomes 60.4: a tenth of a point invented on the one number this card exists to
   * state, on the largest line of the book, which is exactly the line it names.
   */
  it('states the share the line really has, not one rounded on the way here', async () => {
    const { svc } = makeService();
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        // 60349 of a book of 100000. Two decimals first would say 60.35, then 60.4.
        positions: [
          {
            name: 'Gros ETF',
            accountId: 'pea-1',
            weight: 60.349,
            accountType: 'pea',
            feesTotal: null,
          },
          {
            name: 'Petit ETF',
            accountId: 'pea-1',
            weight: 39.651,
            accountType: 'pea',
            feesTotal: null,
          },
        ],
      }),
    };
    const svcExact = new RecommendationsService(
      (svc as unknown as { prisma: unknown }).prisma as never,
      (svc as unknown as { valuation: unknown }).valuation as never,
      positions as never,
    );
    const card = (await svcExact.build('user-1')).recommendations.find(
      (r) => r.id === 'diversification',
    );
    expect(card?.metric).toBe('60,3\u202f%');
  });

  /**
   * A book with no denominator gets no verdict.
   *
   * With `weight` at zero for want of a division, the heaviest line read as 0 % of the
   * book, which falls in the "under a quarter" band: the page congratulated a reader on
   * how well spread their portfolio was, and scored that dimension a perfect one, about
   * lines not one of which could be valued.
   */
  it('says nothing about the spread of a book whose lines have no value', async () => {
    const { svc } = makeService();
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: null, total: null },
        positions: [
          {
            name: 'Sans prix',
            accountId: 'pea-1',
            weight: null,
            accountType: 'pea',
            feesTotal: null,
          },
          {
            name: 'Sans prix non plus',
            accountId: 'pea-1',
            weight: null,
            accountType: 'pea',
            feesTotal: null,
          },
        ],
      }),
    };
    const svcBlind = new RecommendationsService(
      (svc as unknown as { prisma: unknown }).prisma as never,
      (svc as unknown as { valuation: unknown }).valuation as never,
      positions as never,
    );
    const res = await svcBlind.build('user-1');
    expect(res.recommendations.find((r) => r.id === 'diversification')).toBeUndefined();
    // And the dimension is left out of the score rather than counted as a perfect one.
    const withCard = await svc.build('user-1');
    expect(res.score).not.toBe(withCard.score);
  });

  it('returns no score and no cards for an empty portfolio', async () => {
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
      goal: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '0', liabilities: '0', net: '0' },
        allocation: [],
        accounts: [],
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    const svc = new RecommendationsService(prisma as never, valuation as never, positions as never);

    const res = await svc.build('user-1');
    expect(res.recommendations).toHaveLength(0);
    // Null, not 100: no dimension applied, so the health of this portfolio is
    // unknown. A brand new account opened this page on a full green 100 / 100.
    expect(res.score).toBeNull();
  });
});

/**
 * The service above answers in either language and always has. The controller is
 * what decided which one, and it decided wrong: it read a `?lang=` the web app has
 * never sent on this route and fell back to French, so `/conseils` was a French page
 * inside an English interface. The tests over the service could not see it, because
 * they call `build` with the locale in hand.
 *
 * `currentLocale()` is the fix and this is what pins it: the language of the request
 * is what reaches `build`, whether it arrived as the parameter or as the
 * `Accept-Language` the app sets on every call.
 */
describe('RecommendationsController', () => {
  const controllerFor = () => {
    const build = vi.fn().mockResolvedValue({ score: null, recommendations: [] });
    return {
      build,
      controller: new RecommendationsController({ build } as unknown as RecommendationsService),
    };
  };

  it('builds the advice in the language of the request', async () => {
    const { build, controller } = controllerFor();
    const user = { id: 'user-1' } as AuthUser;

    await runWithLocale('en', () => controller.get(user));
    expect(build).toHaveBeenLastCalledWith('user-1', 'en');

    await runWithLocale('fr', () => controller.get(user));
    expect(build).toHaveBeenLastCalledWith('user-1', 'fr');
  });

  it('falls back to French outside a request', async () => {
    // A cron job or a bootstrap call runs with no locale in the store, and a log line
    // wants the default rather than a throw.
    const { build, controller } = controllerFor();
    await controller.get({ id: 'user-1' } as AuthUser);
    expect(build).toHaveBeenLastCalledWith('user-1', 'fr');
  });
});

/**
 * The reserve this advice speaks of is the one the reader named.
 *
 * Two liquid accounts, one of them linked to the cushion: the months the cushion page and
 * the Synthese tile both show come from that account alone. Dividing both accounts by the
 * same monthly cost gives a larger figure, and this card carries the word "matelas": it
 * would contradict the two screens in their own words.
 */
describe('RecommendationsService: the months of reserve', () => {
  const cashAccount = (id: string, name: string, type: string, valueEur: string) => ({
    id,
    name,
    type,
    institution: null,
    assetClass: 'cash',
    valueEur,
    gainAbs: null,
    gainPct: null,
    costBasis: null,
    archived: false,
    contributionsEur: null,
    openedAt: null,
  });

  function ownerService(cushion: Cushion) {
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      // Twelve months of spending, so the monthly cost is the cushion's own. A whole row,
      // because the spending is read through `countedTransactions`, which pairs the
      // transfers between the reader's own accounts before counting anything and
      // therefore reads the label, the date and the account too.
      transaction: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'tx-1',
            accountId: 'courant',
            date: new Date(),
            amount: new Decimal('-9000'),
            label: 'Dépenses de l’année',
            categoryId: null,
          },
        ]),
        findFirst: vi.fn().mockResolvedValue({ date: new Date('2020-01-01') }),
      },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
      goal: { findFirst: vi.fn().mockResolvedValue(cushion) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '27840.00', liabilities: '0', net: '27840.00' },
        allocation: [{ assetClass: 'cash', valueEur: '27840.00', pct: 100 }],
        accounts: [
          cashAccount('courant', 'Banque du Toucan', 'checking', '18540.00'),
          cashAccount('livret', 'Livret A', 'savings', '9300.00'),
        ],
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    return new RecommendationsService(prisma as never, valuation as never, positions as never);
  }

  const liquidity = async (svc: RecommendationsService) =>
    (await svc.build('user-1')).recommendations.find((r) => r.id === 'liquidity');

  it('counts the account linked to the cushion, not every liquid account', async () => {
    const card = await liquidity(
      ownerService({
        accountIds: ['courant'],
        monthlyExpenses: new Decimal('750.00'),
        monthsCovered: 6,
      }),
    );
    // To the decimal, like every band: rounded to whole months, two figures either side
    // of a threshold print the same words and carry opposite verdicts.
    expect(card?.metric).toBe('24,7 mois');
    expect(card?.detail).toContain('24,7 mois');
    expect(card?.detail).toContain('matelas de sécurité');
    // The figure the two accounts together would give.
    expect(card?.detail).not.toContain('37,1');
  });

  it('speaks of every liquid account while no cushion is stated', async () => {
    const card = await liquidity(ownerService(null));
    // Every liquid account over the monthly cost. No other screen states a rival figure
    // while the reader has named no account.
    expect(card?.metric).toBe('37,1 mois');
    expect(card?.detail).toContain('Vos liquidités');
  });

  it('does not fall back on the liquid accounts when the linked one is gone', async () => {
    const card = await liquidity(
      ownerService({
        accountIds: ['compte-efface'],
        monthlyExpenses: new Decimal('750.00'),
        monthsCovered: 6,
      }),
    );
    // No month is stated: the cash share counts no months and can contradict no screen.
    expect(card?.detail).not.toContain('mois');
    expect(card?.title).toBe('Part de liquidités élevée');
  });
});

/**
 * The reserve is read against the months its reader asked for, never against the course.
 *
 * The defect, in one reader: ten months of reserve, and a target of twelve they set
 * themselves. `cushionBand` puts ten past the course's nine and this card told them
 * "liquidités abondantes, au-delà d'un matelas de 3 à 9 mois", while /objectifs, at that
 * same moment, showed them a progress bar and the euros still to fund. Someone who states
 * a target and is answered on another scale reads a verdict that is not about them.
 *
 * 60 000 € of wealth, 10 000 € of it on the account funding the cushion, 1 000 € a month:
 * ten months covered, and cash is a sixth of the whole so the idle-cash card below never
 * takes the place of the verdict being measured here.
 */
describe('RecommendationsService: the reserve against its declared target', () => {
  function readerService(monthsCovered: number | null, monthlyExpenses = '1000.00') {
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
      goal: {
        findFirst: vi.fn().mockResolvedValue(
          monthsCovered === null
            ? null
            : {
                accountIds: ['livret'],
                monthlyExpenses: new Decimal(monthlyExpenses),
                monthsCovered,
              },
        ),
      },
    };
    const account = (id: string, type: string, assetClass: string, valueEur: string) => ({
      id,
      name: id,
      type,
      institution: null,
      assetClass,
      valueEur,
      gainAbs: null,
      gainPct: null,
      costBasis: null,
      archived: false,
      contributionsEur: null,
      openedAt: null,
    });
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '60000.00', liabilities: '0', net: '60000.00' },
        allocation: [
          { assetClass: 'equities', valueEur: '50000.00', pct: 83.33 },
          { assetClass: 'cash', valueEur: '10000.00', pct: 16.67 },
        ],
        accounts: [
          account('pea', 'pea', 'equities', '50000.00'),
          account('livret', 'savings', 'cash', '10000.00'),
        ],
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    return new RecommendationsService(prisma as never, valuation as never, positions as never);
  }

  const liquidity = async (svc: RecommendationsService) =>
    (await svc.build('user-1')).recommendations.find((r) => r.id === 'liquidity');

  it('says something else of one reserve when the target says something else', async () => {
    // The scale that used to answer for everyone: ten months is past the course's nine.
    expect(cushionBand(10)).toBe('ample');

    const aimingHigh = await liquidity(readerService(12));
    const aimingLow = await liquidity(readerService(6));

    // One reserve, two targets, two verdicts, and neither of them the course's.
    expect(aimingHigh?.severity).toBe('info');
    expect(aimingHigh?.detail).toContain('cible de 12 mois');
    expect(aimingLow?.severity).toBe('good');
    expect(aimingLow?.detail).toContain('cible de 6 mois est atteinte');

    // Both still print the months they measured, and the same ones.
    expect(aimingHigh?.metric).toBe('10,0 mois');
    expect(aimingLow?.metric).toBe('10,0 mois');

    // The sentence the reader aiming at twelve used to get, which named a range that was
    // never theirs and called their shortfall an abundance.
    expect(aimingHigh?.title).not.toBe('Liquidités abondantes');
    expect(aimingHigh?.detail).not.toContain('3 à 9');
  });

  it('warns the reader who is well short of the months they asked for', async () => {
    // 10 000 € against 2 500 € a month: four months held of the twelve asked for, a third
    // of the target, and the course would have called those four months a sound buffer.
    const card = await liquidity(readerService(12, '2500.00'));
    expect(cushionBand(4)).toBe('serene');
    expect(card?.severity).toBe('warning');
    expect(card?.metric).toBe('4,0 mois');
    expect(card?.detail).toContain('cible de 12 mois');
  });

  it('reads the course only for a reader who has stated nothing', async () => {
    // No cushion row at all: nothing the reader said contradicts the course, and its
    // bands are the only scale there is. This path is unchanged, and has to stay so.
    const card = await liquidity(readerService(null));
    // No expense history either, so no months can be counted: the cash share is a sixth,
    // under the card's own floor, and the rule says nothing rather than inventing a
    // divisor. What matters here is that no target-shaped sentence appears.
    expect(card?.detail ?? '').not.toContain('cible');
  });

  /**
   * A target of zero months, which the slider allows and the route stores.
   *
   * It is a reader saying they hold nothing back, and every reserve on earth clears it.
   * A verdict nobody can fail is not a verdict, so this card says nothing about months --
   * and it does not quietly fall back on the course either, because falling back is the
   * defect itself: the reader has spoken.
   */
  it('says nothing of a reserve held against a target of zero months', async () => {
    const card = await liquidity(readerService(0));
    expect(card).toBeUndefined();
  });
});

/**
 * The day a dated card counts down to.
 *
 * The delay itself is not written here and cannot be: counting calendar days needs the
 * reader's timezone, and a delay rendered into a sentence would be as old as the
 * response their cache still holds. So the assertion is that the day travels as a day,
 * identical in both languages, and that the fifteen cards which count down to nothing
 * say so rather than carrying a date they do not have.
 */
describe('RecommendationsService: the maturity of a dated piece of advice', () => {
  /**
   * An envelope whose tax mark lands `days` calendar days from today, and a portfolio with
   * nothing else in it. The opening date is derived from that distance rather than typed,
   * so the expected day is never a literal that expires.
   *
   * An assurance-vie and its eight years unless `over` names another type; `over` is also
   * where a stated rate goes, which is the one way a PEA reaches the reduced sentence.
   */
  function makeWrapper(days: number, over: Record<string, unknown> = {}) {
    const type = (over.type as string) ?? 'av';
    const years = type === 'pea' ? 5 : 8;
    const now = new Date();
    const mark = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days),
    );
    const openedAt = new Date(
      Date.UTC(mark.getUTCFullYear() - years, mark.getUTCMonth(), mark.getUTCDate()),
    );
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      goal: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '10000', liabilities: '0', net: '10000' },
        allocation: [],
        accounts: [
          {
            id: `${type}-1`,
            name: 'Assurance-vie',
            type: 'av',
            institution: null,
            assetClass: 'equities',
            valueEur: '10000.00',
            gainAbs: null,
            gainPct: null,
            costBasis: null,
            archived: false,
            contributionsEur: null,
            openedAt: openedAt.toISOString().slice(0, 10),
            ...over,
          },
        ],
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    const svc = new RecommendationsService(prisma as never, valuation as never, positions as never);
    return { svc, day: mark.toISOString().slice(0, 10) };
  }

  it('carries the day of the tax threshold, the same in both languages', async () => {
    const { svc, day } = makeWrapper(487);
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);
    const card = fr.recommendations.find((r) => r.id === 'tax-av-1');

    expect(card?.severity).toBe('info');
    expect(card?.deadline).toBe(day);
    // The metric is the same day in the reader's punctuation, and the two must not be
    // able to drift apart: the delay stands beside that date on the card.
    expect(card?.metric).toBe(`${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`);
    expect(en.recommendations.find((r) => r.id === 'tax-av-1')?.deadline).toBe(day);
  });

  /**
   * What the card says of a mature envelope, and that is two sentences and not one.
   *
   * One sentence covering both says the gains leave income tax behind on withdrawal. True
   * of a mature PEA, false of a mature assurance-vie, whose income tax falls to 7.5 %
   * above the allowance, which the course shipped in the same product already teaches.
   */
  it('does not call a mature life-insurance contract exempt from income tax', async () => {
    const { svc } = makeWrapper(-40);
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);
    const card = fr.recommendations.find((r) => r.id === 'tax-av-1');

    expect(card?.detail).not.toContain('exonérés');
    // Both rates named, and both from the shared table: the social levies, plus the
    // income tax above an allowance this application does not know.
    expect(card?.detail).toContain('17,2\u202f% de prélèvements sociaux');
    expect(card?.detail).toContain(
      "7,5\u202f% d'impôt sur le revenu au-delà de l'abattement annuel",
    );
    expect(en.recommendations.find((r) => r.id === 'tax-av-1')?.detail).toContain(
      '17.2% of social levies plus 7.5% of income tax above the annual allowance',
    );
  });

  /**
   * The annual allowance belongs to the assurance-vie and to it alone.
   *
   * A mature PEA is exempt by default, so it gets the other sentence, unless the reader
   * states an income tax rate past five years, which the settings card lets them do. The
   * sentence served then must not mention an allowance a plan does not have: the rate
   * decides which of the two is true, the envelope decides what that rate strikes.
   */
  it('mentions an annual allowance only where one exists', async () => {
    const { svc } = makeWrapper(-40, { type: 'pea', taxMaturedIncomePct: '12.8' });
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);
    const card = fr.recommendations.find((r) => r.id === 'tax-pea-1');

    expect(card?.severity).toBe('good');
    // The stated rate is named and is not zero: the exemption sentence would be false
    // here, and the allowance sentence just as false.
    expect(card?.detail).toContain("12,8\u202f% d'impôt sur le revenu");
    expect(card?.detail).not.toContain('abattement');
    expect(card?.detail).not.toContain('exonérés');
    expect(en.recommendations.find((r) => r.id === 'tax-pea-1')?.detail).not.toContain('allowance');
  });

  /**
   * And a PEA nobody has corrected keeps its own: its gains really do leave income tax
   * behind at five years, which is where the word "exonérés" is right.
   */
  it('keeps the exemption for a PEA nobody has corrected', async () => {
    const { svc } = makeWrapper(-40, { type: 'pea' });
    const fr = await svc.build('user-1', 'fr');
    const card = fr.recommendations.find((r) => r.id === 'tax-pea-1');

    expect(card?.detail).toContain("exonérés d'impôt sur le revenu");
    expect(card?.detail).toContain('18,6\u202f%');
  });

  /**
   * The eight-year threshold stays a deadline even when the rate beyond it does not fall.
   *
   * Past 150 000 EUR of premiums a mature assurance-vie keeps the flat income-tax rate, so
   * the rate does not move; the threshold is what opens the annual allowance, and that is
   * what the card dates. It promises no fall and quotes no rate: it says a withdrawal
   * before that date would cost the contract's seniority, which stays true.
   */
  it('dates the threshold even when the rate beyond it does not fall', async () => {
    const { svc, day } = makeWrapper(487, { taxMaturedIncomePct: '12.8' });
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);
    const card = fr.recommendations.find((r) => r.id === 'tax-av-1');

    expect(card?.deadline).toBe(day);
    expect(card?.severity).toBe('info');
    // No rate in the sentence, so nothing promising a fall: that is what makes it
    // servable on a contract whose rate past the threshold is today's.
    expect(card?.detail).not.toMatch(/\d+,\d+ %/);
    expect(card?.detail).toContain('antériorité fiscale');
    expect(en.recommendations.find((r) => r.id === 'tax-av-1')?.deadline).toBe(day);
  });

  it('dates no advice that counts the days towards nothing', async () => {
    // The matured card names a day the reader has already passed, which is a fact and
    // not a deadline, so it counts down to nothing. Neither do the fifteen others.
    const { svc } = makeWrapper(-40);
    const matured = await svc.build('user-1');
    expect(matured.recommendations.find((r) => r.id === 'tax-av-1')?.severity).toBe('good');
    expect(matured.recommendations.map((r) => r.deadline)).toEqual([null]);

    const { svc: full } = makeService();
    const res = await full.build('user-1');
    expect(res.recommendations.map((r) => r.deadline)).toEqual(res.recommendations.map(() => null));
  });
});

/**
 * The ceiling on what may be paid into an envelope.
 *
 * Every assertion here is about the same distinction: the ceiling counts payments, and
 * the value of the account is not one of them. The fixtures are deliberately worth far
 * more than the ceiling while having been paid a fraction of it, because that is the
 * portfolio a card reading `valueEur` would call full.
 */
describe('RecommendationsService: the ceiling on payments', () => {
  function makeCapService(over: Record<string, unknown> = {}) {
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      goal: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '400000', liabilities: '0', net: '400000' },
        allocation: [],
        accounts: [
          {
            id: 'pea-1',
            name: 'PEA Toucan',
            type: 'pea',
            institution: null,
            assetClass: 'equities',
            // Four hundred thousand euros of plan, which is an ordinary PEA: what fills a
            // ceiling is the payments below, never this.
            valueEur: '400000.00',
            gainAbs: null,
            gainPct: null,
            costBasis: null,
            archived: false,
            contributionsEur: null,
            openedAt: null,
            ...over,
          },
        ],
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    return new RecommendationsService(prisma as never, valuation as never, positions as never);
  }

  const cap = async (over: Record<string, unknown> = {}, locale: 'fr' | 'en' = 'fr') =>
    (await makeCapService(over).build('user-1', locale)).recommendations.find(
      (r) => r.id === 'cap-pea-1',
    );

  it('says nothing about a plan whose payments the reader has never stated', async () => {
    // The one state this application is actually in for most readers, and the one where a
    // card would have to invent its figure. A plan worth 400 000 EUR is not evidence of
    // anything having been paid into it.
    expect(await cap()).toBeUndefined();
  });

  it('says nothing while there is ordinary room left', async () => {
    expect(await cap({ contributionsEur: '90000.00' })).toBeUndefined();
  });

  it('names what is left once the ceiling is in sight', async () => {
    const card = await cap({ contributionsEur: '138000.00' });
    expect(card?.severity).toBe('info');
    expect(card?.category).toBe('caps');
    expect(card?.title).toBe('Plafond de versements en vue');
    expect(card?.detail).toContain('PEA Toucan');
    expect(card?.detail.replace(/\u202f|\u00a0/g, ' ')).toContain('12 000,00 \u20ac');
    // The ceiling is a round figure the law wrote, and reads as one.
    expect(card?.detail.replace(/\u202f|\u00a0/g, ' ')).toContain('150 000 \u20ac');
    expect(card?.metric?.replace(/\u202f|\u00a0/g, ' ')).toBe('92 %');
  });

  it('never prints a full ceiling while there is room left', async () => {
    const card = await cap({ contributionsEur: '149400.00' });
    expect(card?.title).toBe('Plafond de versements en vue');
    expect(card?.metric?.replace(/\u202f|\u00a0/g, ' ')).toBe('99 %');
  });

  it('says a full plan keeps earning', async () => {
    const card = await cap({ contributionsEur: '150000.00' });
    expect(card?.severity).toBe('info');
    expect(card?.title).toBe('Plafond de versements atteint');
    // The half of the rule a holder acts on: full means no more payments, it does not
    // mean the plan has stopped working.
    expect(card?.detail).toContain('les gains et les dividendes réinvestis ne consomment pas');
    const en = await cap({ contributionsEur: '150000.00' }, 'en');
    expect(en?.detail).toContain('consume none of that ceiling');
  });

  it('keeps the same card over the ceiling, without calling it an error', async () => {
    const card = await cap({ contributionsEur: '156000.00' });
    expect(card?.title).toBe('Plafond de versements atteint');
    expect(card?.severity).toBe('info');
  });

  it('says nothing about a type with no ceiling, or about an archived plan', async () => {
    expect(await cap({ type: 'av', contributionsEur: '150000.00' })).toBeUndefined();
    expect(await cap({ contributionsEur: '150000.00', archived: true })).toBeUndefined();
  });

  it('scores no dimension', async () => {
    // A plan filled to its ceiling is a plan that worked. Averaging it into the health
    // score would mark a reader down for having saved.
    const res = await makeCapService({ contributionsEur: '150000.00' }).build('user-1');
    expect(res.score).toBeNull();
  });

  it('opens the account it is about', async () => {
    expect((await cap({ contributionsEur: '150000.00' }))?.subject).toEqual({
      kind: 'account',
      id: 'pea-1',
      category: 'investissement',
    });
  });
});

/**
 * What each card offers to open.
 *
 * A card names one thing or it names the portfolio, and only the first can be opened.
 * The assertion is on the subject a rule fills rather than on a path: an address is the
 * web app's business, and `/v1` reads this same response.
 */
describe('RecommendationsService: what a card opens', () => {
  it('sends each card to the thing its sentence names', async () => {
    const { svc } = makeService();
    const res = await svc.build('user-1');
    const subjects = Object.fromEntries(res.recommendations.map((r) => [r.id, r.subject]));

    // The heaviest line is held by one account, and that account's screen lists it.
    expect(subjects.diversification).toEqual({
      kind: 'account',
      id: 'pea-1',
      category: 'investissement',
    });
    expect(subjects['tax-pea-1']).toEqual({
      kind: 'account',
      id: 'pea-1',
      category: 'investissement',
    });
    expect(subjects.crypto).toEqual({ kind: 'accountCategory', key: 'crypto' });
    expect(subjects.fees).toEqual({ kind: 'fees' });
    // Regularity is about twelve months of buying across the whole portfolio, and the
    // cash share below is about every liquid account at once. Neither names one thing, so
    // neither carries a subject rather than pointing at an approximation of one.
    expect(subjects.regularity).toBeNull();
    expect(subjects.liquidity).toBeNull();
  });

  it('sends a card measured against a stated cushion to that cushion', async () => {
    const { svc } = makeService({
      accountIds: ['pea-1'],
      monthlyExpenses: new Decimal('1000'),
      monthsCovered: 6,
    });
    const res = await svc.build('user-1');
    expect(res.recommendations.find((r) => r.id === 'liquidity')?.subject).toEqual({
      kind: 'cushion',
    });
  });
});

/**
 * The ceiling on a passbook, where the figure this application holds is the balance and
 * the ceiling counts the payments.
 *
 * The two cannot be separated: a balance is what was paid in plus every year of interest
 * since the account was opened. So the assertions here are as much about what the card
 * refuses to say as about what it says.
 */
describe('RecommendationsService: the ceiling on a passbook', () => {
  function makeSavingsService(accounts: Record<string, unknown>[]) {
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      transaction: { findMany: vi.fn().mockResolvedValue([]) },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      goal: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '100000', liabilities: '0', net: '100000' },
        allocation: [],
        accounts: accounts.map((over, i) => ({
          id: `livret-${i + 1}`,
          name: 'Livret A',
          type: 'savings',
          institution: null,
          assetClass: 'cash',
          valueEur: '10000.00',
          gainAbs: null,
          gainPct: null,
          costBasis: null,
          archived: false,
          contributionsEur: null,
          savingsProduct: null,
          openedAt: null,
          ...over,
        })),
      }),
    };
    const positions = {
      computeForUser: vi.fn().mockResolvedValue({
        summary: { unrealized: 0, realized: 0, total: 0 },
        positions: [],
      }),
    };
    return new RecommendationsService(prisma as never, valuation as never, positions as never);
  }

  const cards = async (over: Record<string, unknown>, locale: 'fr' | 'en' = 'fr') =>
    (await makeSavingsService([over]).build('user-1', locale)).recommendations.filter(
      (r) => r.category === 'caps',
    );

  it('says nothing about a passbook whose product nobody has stated', async () => {
    // The state most passbooks are in. Falling back on the commonest product's figure
    // would put a legal number about the wrong product in front of a reader.
    expect(await cards({ valueEur: '30000.00' })).toEqual([]);
  });

  it('says nothing about a product the law caps at nothing', async () => {
    expect(await cards({ savingsProduct: 'autre', valueEur: '90000.00' })).toEqual([]);
  });

  it('says nothing while there is ordinary room left', async () => {
    expect(await cards({ savingsProduct: 'livret_a', valueEur: '12000.00' })).toEqual([]);
  });

  it('gives a floor and not a figure while the ceiling is in sight', async () => {
    const [card] = await cards({ savingsProduct: 'livret_a', valueEur: '21000.00' });
    expect(card?.severity).toBe('info');
    expect(card?.title).toBe('Plafond du livret en vue');
    // 1 950 EUR is the gap to the ceiling, and the room left is never smaller than it:
    // the interest already in the balance consumed none of the ceiling. Said as a
    // certainty, this figure would be short by that interest and would stop a reader
    // paying in before they had to.
    const detail = card!.detail.replace(/\u202f|\u00a0/g, ' ');
    expect(detail).toContain('au moins 1 950,00 €');
    expect(detail).toContain('22 950 €');
  });

  it('says a full passbook keeps earning', async () => {
    const [card] = await cards({
      savingsProduct: 'livret_a',
      valueEur: '23400.00',
    });
    expect(card?.title).toBe('Livret au niveau de son plafond');
    // The half of the rule that decides whether a reader leaves their money where it is.
    expect(card?.detail).toContain("les intérêts s'ajoutent au-delà et produisent eux-mêmes");
    // And it never claims to know what was paid in.
    expect(card?.detail).toContain('Badlen connaît le solde');
    const [en] = await cards({ savingsProduct: 'livret_a', valueEur: '23400.00' }, 'en');
    expect(en?.detail).toContain('interest is added beyond it and earns interest of its own');
  });

  it('never states what is left once the balance is past the ceiling', async () => {
    // Whether the payments themselves reached the ceiling is something only the holder's
    // bank knows, so no figure is named for it either way.
    const [card] = await cards({ savingsProduct: 'livret_a', valueEur: '23400.00' });
    expect(card?.detail).not.toContain('au moins');
    expect(card?.detail).not.toContain('reste');
  });

  it('reads each product against its own ceiling', async () => {
    // A livret jeune is capped at a fourteenth of a Livret A. One figure for savings at
    // large would be measured against nothing.
    expect(await cards({ savingsProduct: 'livret_jeune', valueEur: '1550.00' })).toHaveLength(1);
    expect(await cards({ savingsProduct: 'ldds', valueEur: '1550.00' })).toEqual([]);
  });

  it('speaks once per passbook, and not at all for a closed one', async () => {
    const svc = makeSavingsService([
      { savingsProduct: 'livret_a', valueEur: '23000.00', name: 'Livret A' },
      { savingsProduct: 'ldds', valueEur: '12000.00', name: 'LDDS' },
      { savingsProduct: 'lep', valueEur: '10000.00', name: 'LEP fermé', archived: true },
    ]);
    const caps = (await svc.build('user-1')).recommendations.filter((r) => r.category === 'caps');
    expect(caps.map((r) => r.id)).toEqual(['cap-livret-1', 'cap-livret-2']);
    expect(caps.map((r) => r.detail.split(' ')[0])).toEqual(['Livret', 'LDDS']);
    expect(caps.map((r) => r.subject)).toEqual([
      { kind: 'account', id: 'livret-1', category: 'livret' },
      { kind: 'account', id: 'livret-2', category: 'livret' },
    ]);
  });

  it('scores no dimension', async () => {
    const res = await makeSavingsService([
      { savingsProduct: 'livret_a', valueEur: '23000.00' },
    ]).build('user-1');
    expect(res.score).toBeNull();
  });
});
