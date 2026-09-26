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
      { name: 'Mappemonde Actions', weight: 70, accountType: 'pea', feesTotal: 500 },
      { name: 'Bitcoin', weight: 30, accountType: 'crypto_wallet', feesTotal: 80 },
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
    expect(byId['diversification']?.metric).toBe('70,0 %');

    // Liquidity: 30000 cash / 2000 monthly ~= 15 months. Above the course's "3 to 9
    // months" range, so the same band the goals page paints for it: ample, and said as an
    // observation rather than as a problem. This rule used to call anything under 18
    // months healthy, a ceiling that came from none of the course's three ranges and
    // cleared the top of the widest -- so one reserve got two verdicts on two screens.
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
    expect(byId['tax-pea-1']?.detail).toContain('prélèvements sociaux de 18,6 %');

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
    expect(byId['diversification']?.metric).toBe('70.0 %');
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
   * off `PositionsService`'s own `weight` -- which is `value / total * 100`, so the
   * heaviest by value and the heaviest by weight are the same row. This card reads the
   * same field of the same row of the same answer, and it says more with it: three bands
   * instead of one sentence, and a share of the health score. The card was therefore
   * dropped when `/positions` was retired rather than moved, and this test is the claim
   * behind that: the day this metric stops being the top line's weight, the figure the
   * maintainer was told is "written elsewhere" has stopped being written anywhere.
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
    expect(card?.metric).toBe(`${heaviest.weight.toFixed(1).replace('.', ',')} %`);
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
          { name: 'Gros ETF', weight: 60.349, accountType: 'pea', feesTotal: null },
          { name: 'Petit ETF', weight: 39.651, accountType: 'pea', feesTotal: null },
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
    expect(card?.metric).toBe('60,3 %');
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
          { name: 'Sans prix', weight: null, accountType: 'pea', feesTotal: null },
          { name: 'Sans prix non plus', weight: null, accountType: 'pea', feesTotal: null },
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
 * La reserve dont ce conseil parle est celle que le lecteur a designee.
 *
 * Deux comptes liquides, un seul lie au matelas : 49 638 € sur 750 € par mois font 66,2
 * mois, la ligne que /objectifs/matelas et la tuile Synthese affichent toutes les deux.
 * Diviser les 74 617 € des deux comptes par ce meme mois donnerait 99,5, et ce conseil
 * porte le mot « matelas » : il aurait contredit les deux ecrans avec leurs propres mots.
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
    openedAt: null,
  });

  function ownerService(cushion: Cushion) {
    const prisma = {
      trade: { findMany: vi.fn().mockResolvedValue([]) },
      // 9 000 € sur douze mois : 750 € par mois, le meme mois que le matelas. Une ligne
      // entiere, parce que la depense se lit desormais par `countedTransactions`, qui
      // apparie les virements entre comptes du lecteur avant de compter quoi que ce soit
      // et regarde donc aussi le libelle, la date et le compte.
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
      },
      category: { findMany: vi.fn().mockResolvedValue([]) },
      holding: { findMany: vi.fn().mockResolvedValue([]) },
      goal: { findFirst: vi.fn().mockResolvedValue(cushion) },
    };
    const valuation = {
      computeForUser: vi.fn().mockResolvedValue({
        netWorth: { gross: '74617.22', liabilities: '0', net: '74617.22' },
        allocation: [{ assetClass: 'cash', valueEur: '74617.22', pct: 100 }],
        accounts: [
          cashAccount('courant', 'Banque du Toucan', 'checking', '49638.00'),
          cashAccount('livret', 'Livret A', 'savings', '24979.22'),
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
    // A la decimale pres, comme toutes les bandes : arrondir au mois entier faisait
    // porter deux verdicts opposes a un meme chiffre imprime une fois le plafond ramene
    // a 9 -- 8,6 et 9,4 s affichaient tous deux « 9 mois ».
    expect(card?.metric).toBe('66,2 mois');
    expect(card?.detail).toContain('66,2 mois');
    expect(card?.detail).toContain('matelas de sécurité');
    // Le chiffre des deux comptes reunis, celui que ce conseil donnait.
    expect(card?.detail).not.toContain('99');
  });

  it('speaks of every liquid account while no cushion is stated', async () => {
    const card = await liquidity(ownerService(null));
    // 74 617,22 / 750 : les 99 mois du proprietaire. Aucun autre ecran n avance de
    // chiffre concurrent tant que le lecteur n a designe aucun compte.
    expect(card?.metric).toBe('99,5 mois');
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
    // Aucun mois n'est avance : la part des liquidites, qui ne compte pas de mois et ne
    // peut donc contredire aucun ecran.
    expect(card?.detail).not.toContain('mois');
    expect(card?.title).toBe('Part de liquidités élevée');
  });
});

/**
 * The reserve is read against the months its reader asked for, never against the course.
 *
 * The defect, in one reader: ten months of reserve, and a target of twelve they set
 * themselves. `cushionBand` puts ten past the course's nine and this card told them
 * "liquidités abondantes, au-delà d'un matelas de 3 à 9 mois" -- while /objectifs, at that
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

    // One reserve, two targets, two verdicts -- and neither of them the course's.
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
   * Ce que dit la carte d'une enveloppe mûre, et c'est deux phrases et non une.
   *
   * Une seule les couvrait toutes les deux jusqu'au 6 septembre 2026 : « les gains sont
   * exonérés d'impôt sur le revenu au retrait ». Vrai d'un PEA de plus de cinq ans, faux
   * d'une assurance-vie de plus de huit ans, dont l'impôt tombe à 7,5 % au-delà de
   * l'abattement — ce que le cours embarqué dans le même produit enseignait déjà.
   */
  it('does not call a mature life-insurance contract exempt from income tax', async () => {
    const { svc } = makeWrapper(-40);
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);
    const card = fr.recommendations.find((r) => r.id === 'tax-av-1');

    expect(card?.detail).not.toContain('exonérés');
    // Les deux taux nommés, et ils viennent de la table partagée : 17,2 % de prélèvements
    // sociaux, plus 7,5 % d'impôt au-delà d'un abattement que Badlen ne connaît pas.
    expect(card?.detail).toContain('17,2 % de prélèvements sociaux');
    expect(card?.detail).toContain("7,5 % d'impôt sur le revenu au-delà de l'abattement annuel");
    expect(en.recommendations.find((r) => r.id === 'tax-av-1')?.detail).toContain(
      '17.2 % of social levies plus 7.5 % of income tax above the annual allowance',
    );
  });

  /**
   * L'abattement annuel est celui de l'assurance-vie, et d'elle seule.
   *
   * Un PEA mûr est exonéré par défaut, donc il reçoit l'autre phrase — sauf si le lecteur
   * saisit un impôt sur le revenu après cinq ans, ce que la carte de réglage lui permet
   * depuis ce chantier. La phrase servie alors ne doit pas lui parler d'un abattement
   * annuel qu'un plan n'a pas : le taux décide de laquelle des deux nouvelles est vraie,
   * l'enveloppe décide de ce que ce taux frappe.
   */
  it('mentions an annual allowance only where one exists', async () => {
    const { svc } = makeWrapper(-40, { type: 'pea', taxMaturedIncomePct: '12.8' });
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);
    const card = fr.recommendations.find((r) => r.id === 'tax-pea-1');

    expect(card?.severity).toBe('good');
    // Le taux saisi est nommé, et il n'est pas nul : la phrase de l'exonération serait
    // fausse ici, celle de l'abattement le serait autant.
    expect(card?.detail).toContain("12,8 % d'impôt sur le revenu");
    expect(card?.detail).not.toContain('abattement');
    expect(card?.detail).not.toContain('exonérés');
    expect(en.recommendations.find((r) => r.id === 'tax-pea-1')?.detail).not.toContain('allowance');
  });

  /**
   * Et un PEA que personne n'a corrigé garde la sienne : ses gains quittent vraiment
   * l'impôt sur le revenu à cinq ans, donc c'est là que le mot « exonérés » est juste.
   */
  it('keeps the exemption for a PEA nobody has corrected', async () => {
    const { svc } = makeWrapper(-40, { type: 'pea' });
    const fr = await svc.build('user-1', 'fr');
    const card = fr.recommendations.find((r) => r.id === 'tax-pea-1');

    expect(card?.detail).toContain("exonérés d'impôt sur le revenu");
    expect(card?.detail).toContain('18,6 %');
  });

  /**
   * Le cap des huit ans reste une échéance même quand le taux d'après ne baisse pas.
   *
   * Le cas nommé par la loi : au-delà de 150 000 EUR de versements, l'impôt d'une
   * assurance-vie mûre reste à 12,8 %. Le taux ne bouge donc pas, mais le cap est ce qui
   * ouvre l'abattement annuel, et c'est lui que la carte date. Elle ne promet aucune
   * baisse de taux et n'en cite aucun : elle dit qu'un retrait avant cette date coûterait
   * l'antériorité du contrat, ce qui reste vrai.
   */
  it('dates the threshold even when the rate beyond it does not fall', async () => {
    const { svc, day } = makeWrapper(487, { taxMaturedIncomePct: '12.8' });
    const [fr, en] = await Promise.all([svc.build('user-1', 'fr'), svc.build('user-1', 'en')]);
    const card = fr.recommendations.find((r) => r.id === 'tax-av-1');

    expect(card?.deadline).toBe(day);
    expect(card?.severity).toBe('info');
    // Aucun taux dans la phrase, donc rien qui promette une baisse : c'est ce qui la rend
    // servable sur un contrat dont le taux d'après le cap est celui d'aujourd'hui.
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
