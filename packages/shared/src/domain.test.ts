import { describe, it, expect } from 'vitest';
import {
  clip,
  isStatableDay,
  latestStatableDay,
  categoryRecordsDatedFlows,
  recordsDatedFlows,
  accountAssetClass,
  accountTypeLabel,
  STORED_CATEGORIES,
  ASSET_CLASSES,
  assetClassLabel,
  assetClassPhrase,
  accountCategoryOf,
  ACCOUNT_CATEGORIES,
  compareCategories,
  isAccountCategory,
  storedCategoryOf,
  storedHistoryFits,
  REAL_ESTATE_KINDS,
  categoryLabel,
  contributionCapEur,
  CONTRIBUTION_CAP_EUR,
  cushionBand,
  emergencyFundStatus,
  goalTrajectory,
  monthsToCover,
  foldForSearch,
  hasCashPocket,
  isLiabilityAccount,
  transactionSearchText,
  ACCOUNT_TYPES,
} from './domain.js';
import * as domain from './domain.js';
import { PEA_CONTRIBUTION_CAP_EUR } from './external-rules.js';
import { LOCALES } from './locale.js';

/**
 * The fold both searches of this application compare through: the operations, whose stored
 * `searchText` column is written with it, and the Learn area, whose vocabulary is filtered
 * with it. Proved here rather than on either side, because the property that matters is
 * the one they share, and because the migration that repairs the stored column leans on
 * the shape of the function rather than on its output.
 */
describe('clip', () => {
  it('cuts to the bound and never leaves half of a surrogate pair', () => {
    expect(clip('abc', 5)).toBe('abc');
    expect(clip('abcdef', 3)).toBe('abc');
    expect(clip('ab😀', 3)).toBe('ab');
  });
});

describe('the fold a search compares through', () => {
  it('drops the case and the accents', () => {
    expect(foldForSearch('Café')).toBe('cafe');
    expect(foldForSearch('CAFÉ DE LA GARE')).toBe('cafe de la gare');
    expect(foldForSearch('Épargne')).toBe('epargne');
  });

  it('spells out the three ligatures that do not decompose', () => {
    expect(foldForSearch('Au Cœur du Pain')).toBe('au coeur du pain');
    expect(foldForSearch('Æquilibre')).toBe('aequilibre');
    expect(foldForSearch('Straße')).toBe('strasse');
  });

  /**
   * The reason for the fourth step. A hyphen and an apostrophe hold two words apart in
   * writing and are not heard when the words are said, so the reader who types them and
   * the reader who does not are asking the same question.
   */
  it('turns a hyphen and an apostrophe into a space, so both spellings meet', () => {
    expect(foldForSearch('Assurance-vie')).toBe('assurance vie');
    expect(foldForSearch('assurance vie')).toBe('assurance vie');
    expect(foldForSearch("Dîner d'équipe")).toBe('diner d equipe');
    expect(foldForSearch('Dîner d’équipe')).toBe('diner d equipe');
  });

  /**
   * A space and not nothing, and this is the assertion that says why: dropped, the stored
   * form would be `assurancevie`, and the reader typing the two words would find nothing.
   * The separator is spaced out so that the words on either side of it stay words.
   */
  it('spaces the separator out rather than dropping it', () => {
    expect(foldForSearch('compte-titres')).not.toBe('comptetitres');
    expect(foldForSearch('compte-titres').includes('compte titres')).toBe(true);
  });

  /**
   * The property the `20260814090000_search_text_separators` migration is built on: the
   * separator step is last and per-character, so a value folded by the previous version of
   * this function is brought level by that step alone, without recomputing anything. Break
   * this and the migration silently stops repairing the rows it claims to repair.
   */
  it('keeps the separator step last, so an already-folded value can be repaired in place', () => {
    const previously = (text: string) =>
      text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/œ/g, 'oe')
        .replace(/æ/g, 'ae')
        .replace(/ß/g, 'ss');
    for (const text of [
      'PRLV ASSURANCE-VIE LUXOR',
      "Dîner d'équipe, à refacturer",
      'Au Cœur du Pain',
      'Virement salaire',
      'Straße Æquilibre',
    ]) {
      expect(previously(text).replace(/[-'’]/g, ' '), text).toBe(foldForSearch(text));
    }
  });

  /** Label and note stay two texts, so no term straddles the join. */
  it('joins the two searchable texts of an operation with a newline', () => {
    expect(transactionSearchText('Café', 'Déjeuner')).toBe('cafe\ndejeuner');
    expect(transactionSearchText('Café')).toBe('cafe');
    expect(transactionSearchText('Café', '')).toBe('cafe');
  });
});

/**
 * Crowdlending files under `bonds`. The class answers a risk question, and the risk of a
 * crowdlending line is a borrower defaulting rather than a property market falling, which
 * is also the hue the ring by category draws it in (`CATEGORY_COLOR` in the web app).
 *
 * The category stays its own bucket, so a reader who wants to see it apart still can.
 * Only the coarser view merges it with the other lending.
 */
describe('crowdlending as an asset class', () => {
  it('files under bonds, not under real estate', () => {
    expect(accountAssetClass('crowdlending')).toBe('bonds');
  });

  it('leaves real estate to property alone', () => {
    expect(accountAssetClass('real_estate')).toBe('real_estate');
  });

  it('keeps its own category, so the finer view still separates the two', () => {
    expect(storedCategoryOf({ type: 'crowdlending' })).toBe('crowdlending');
    expect(storedCategoryOf({ type: 'real_estate' })).toBe('immobilier');
  });

  /** Neither label names the other thing, in either language. */
  it('names one thing per class label, in both languages', () => {
    for (const locale of LOCALES) {
      for (const text of [
        assetClassLabel('real_estate', locale),
        assetClassPhrase('real_estate', locale),
        assetClassLabel('bonds', locale),
        assetClassPhrase('bonds', locale),
      ]) {
        expect(text.toLowerCase(), `${text}/${locale}`).not.toContain('crowdlending');
      }
    }
    expect(assetClassLabel('real_estate', 'fr')).toBe('Immobilier');
    expect(assetClassLabel('real_estate', 'en')).toBe('Real estate');
    expect(assetClassPhrase('real_estate', 'fr')).toBe("L'immobilier");
  });
});

describe('object (collectible) account type', () => {
  it('maps to the collectible asset class', () => {
    expect(accountAssetClass('object')).toBe('collectible');
  });

  it('is grouped under the objets category, not a liability', () => {
    expect(storedCategoryOf({ type: 'object' })).toBe('objets');
    expect(isLiabilityAccount('object')).toBe(false);
  });

  it('collectible is a known asset class with a label', () => {
    expect(ASSET_CLASSES).toContain('collectible');
    expect(assetClassLabel('collectible')).toBeTruthy();
  });
});

describe('the cash pocket of an envelope', () => {
  it('is expected on the two securities envelopes and on a wallet', () => {
    expect(hasCashPocket('pea')).toBe(true);
    expect(hasCashPocket('cto')).toBe(true);
    expect(hasCashPocket('crypto_wallet')).toBe(true);
  });

  it('is not expected on an assurance-vie, whose euro fund is a support and not cash', () => {
    expect(hasCashPocket('av')).toBe(false);
  });

  it('is not expected wherever the stated balance is already the whole account', () => {
    // The distinction the pocket exists for: on these types a stated balance IS the
    // account, and naming it "cash beside the lines" would be a lie about every one of
    // them. `other` is out for the reason it is out of every derived list here.
    for (const type of ['checking', 'savings', 'crowdlending', 'real_estate', 'object', 'other']) {
      expect(hasCashPocket(type), type).toBe(false);
    }
  });

  it('is never expected on a debt', () => {
    for (const type of ACCOUNT_TYPES.filter(isLiabilityAccount)) {
      expect(hasCashPocket(type), type).toBe(false);
    }
  });

  it('answers for every declared type, and for nothing outside the list', () => {
    // The list is named type by type rather than derived, so this is what keeps a type
    // added to ACCOUNT_TYPES from silently acquiring or missing a pocket: every declared
    // value is answered here, and the three that are in are exactly these three.
    expect(ACCOUNT_TYPES.filter(hasCashPocket)).toEqual(['cto', 'pea', 'crypto_wallet']);
    expect(hasCashPocket('not_a_type')).toBe(false);
  });
});

describe('the ceiling on payments into an envelope', () => {
  it('is 150 000 euros on a PEA', () => {
    expect(contributionCapEur('pea')).toBe(150_000);
    expect(contributionCapEur('pea')).toBe(PEA_CONTRIBUTION_CAP_EUR);
  });

  it('is nothing at all on every other declared type', () => {
    // Named one by one for the same reason the pocket is: a type added to ACCOUNT_TYPES
    // must acquire no ceiling until somebody writes its number into the table, and a
    // ceiling shown on an account that has none is a legal statement about the wrong
    // product. `av` and `cto` are the two that look closest and take what they are paid.
    expect(ACCOUNT_TYPES.filter((it) => contributionCapEur(it) !== null)).toEqual(['pea']);
    expect(contributionCapEur('not_a_type')).toBe(null);
  });

  it('has no entry for a product ACCOUNT_TYPES cannot name', () => {
    // The PEA-PME's 225 000 EUR and the PEA jeunes' 20 000 belong in this table the day
    // the type exists to carry them. Until then the table must not pretend: an entry
    // under a key nothing writes would read as support for a product this build files
    // under `pea` and applies 150 000 to.
    expect(Object.keys(CONTRIBUTION_CAP_EUR)).toEqual(['pea']);
  });
});

describe('labels', () => {
  it('translates asset classes, list form and sentence form', () => {
    expect(assetClassLabel('cash', 'fr')).toBe('Liquidités');
    expect(assetClassLabel('cash', 'en')).toBe('Cash');
    // The sentence form carries the French article, which English does not want.
    expect(assetClassPhrase('cash', 'fr')).toBe('Les liquidités');
    expect(assetClassPhrase('cash', 'en')).toBe('Cash');
  });

  it('defaults to French and falls back to the raw key', () => {
    expect(assetClassLabel('cash')).toBe('Liquidités');
    expect(assetClassLabel('nonsense')).toBe('nonsense');
    expect(categoryLabel('nonsense')).toBe('nonsense');
    expect(accountTypeLabel('nonsense')).toBe('nonsense');
  });

  /**
   * One type, two things, and `realEstateKind` is what tells them apart.
   *
   * `storedCategoryOf` answers from the type alone, so a share of paper real estate was
   * filed with the walls and counted with them. This is the refinement, and the label it
   * needs is asserted with the others below, a key with no label is a category that
   * renders as its own slug.
   */
  it('files a share of paper real estate apart from the walls', () => {
    expect(accountCategoryOf({ type: 'real_estate', realEstateKind: 'scpi' })).toBe('papier');
    expect(accountCategoryOf({ type: 'real_estate', realEstateKind: 'locatif' })).toBe(
      'immobilier',
    );
    expect(accountCategoryOf({ type: 'real_estate', realEstateKind: null })).toBe('immobilier');
    expect(categoryLabel('papier', 'en')).toBe('Paper real estate');
  });

  /* The kind travels with a property and with nothing else, so it cannot move an account
     of any other type out of the category its type files it under. */
  it('answers the table for every other type, kind or no kind', () => {
    for (const type of ACCOUNT_TYPES) {
      if (type === 'real_estate') continue;
      expect(accountCategoryOf({ type, realEstateKind: 'scpi' }), type).toBe(
        storedCategoryOf({ type }),
      );
    }
    expect(accountCategoryOf({ type: 'nonsense' })).toBe('autre');
  });

  /**
   * The categories a route may be asked for, and the one thing that list must not be: a
   * second list, written by hand.
   *
   * `GET /dashboard` validated a requested category against the values of the coarse
   * table, which is the answer from the type alone and therefore does not
   * carry `papier`. The word was unknown, the route fell back to "everything", and the
   * Pierre-papier screen drew the reader's entire net worth, 242 150 EUR on the seeded
   * demonstration, for one SCPI worth 1 000, under the heading of that one category. So
   * the accepted set is the range of the finer answer, derived from it here rather than
   * enumerated anywhere.
   */
  it('accepts every category the application can file an account under', () => {
    const reachable = new Set<string>();
    for (const type of [...ACCOUNT_TYPES, 'nonsense']) {
      for (const realEstateKind of [null, ...REAL_ESTATE_KINDS]) {
        reachable.add(accountCategoryOf({ type, realEstateKind }));
      }
    }
    expect([...ACCOUNT_CATEGORIES].sort()).toEqual([...reachable].sort());
    // Which is the coarse table's own values and one more. Named because that one is the
    // whole defect: it is a category the application displays and that list does not hold.
    expect(ACCOUNT_CATEGORIES).toContain('papier');
    expect(ACCOUNT_CATEGORIES).toHaveLength(STORED_CATEGORIES.length + 1);
    for (const value of STORED_CATEGORIES) {
      expect(ACCOUNT_CATEGORIES, value).toContain(value);
    }
  });

  it('refuses a category no account can be filed under', () => {
    expect(isAccountCategory('papier')).toBe(true);
    expect(isAccountCategory('immobilier')).toBe(true);
    expect(isAccountCategory('nimportequoi')).toBe(false);
    // The case matters: these are keys, not words, and `Investissement` is not one.
    expect(isAccountCategory('Investissement')).toBe(false);
    expect(isAccountCategory('')).toBe(false);
    // `all` is the absence of a filter and deliberately not a category. Whoever accepts
    // it accepts it as that, beside this answer and not through it.
    expect(isAccountCategory('all')).toBe(false);
  });

  /**
   * Two doors and not three: the table both answers are built from stays inside the module.
   *
   * It was exported, and being exported is what made it reachable by the readers that meant
   * the other answer, `scope-analysis.service.ts` and the three category columns of the fees
   * screen all indexed it while their own comments promised the grouping the rest of the
   * product uses. A table indexed by a type carries no claim about which question it
   * answers; the two functions do, in their names. So the surface offers only those, and
   * whoever adds a third answer has to get past this.
   */
  it('offers two doors for filing an account, never the table itself', () => {
    expect(Object.keys(domain)).not.toContain('ACCOUNT_CATEGORY');
    expect(typeof domain.accountCategoryOf).toBe('function');
    expect(typeof domain.storedCategoryOf).toBe('function');
    // The two lists a caller might otherwise reach for the table to rebuild.
    expect(domain.ACCOUNT_CATEGORIES.length).toBeGreaterThan(0);
    expect(domain.STORED_CATEGORIES.length).toBeGreaterThan(0);
  });

  /**
   * The order the reader meets them in, and the one thing this list must not be: a set
   * whose order fell out of the loop that derived it.
   *
   * It led with `courant` by accident, then `livret`, then `investissement`, because
   * `ACCOUNT_TYPES` happens to be written that way, and the four categories after them
   * came out in whatever order the account types were declared. The sequence below is the
   * one asked for: what a reader is likeliest to hold, first.
   */
  it('lists the categories commonest holding first', () => {
    expect([...ACCOUNT_CATEGORIES].slice(0, 4)).toEqual([
      'courant',
      'livret',
      'investissement',
      'immobilier',
    ]);
    // A debt is not something owned and `autre` is the bucket, so neither competes for a
    // place among the things a reader holds.
    expect([...ACCOUNT_CATEGORIES].slice(-2)).toEqual(['passif', 'autre']);
  });

  /**
   * Every category this application files an account under has a place in that order.
   *
   * An inventory rather than an assertion: the eleventh category is placed on the edit
   * that files it, not the day somebody notices it came out between Crowdlending and
   * Objets. Unplaced it would still be shown, last, so this reddens instead of
   * hiding it.
   */
  it('places every category it can file an account under', () => {
    // `autre` closes the order, so anything placed sorts before it and anything nobody
    // placed sorts after it. That is the whole test, and it needs no second list.
    for (const key of ACCOUNT_CATEGORIES) {
      if (key === 'autre') continue;
      expect(compareCategories(key, 'autre'), key).toBeLessThan(0);
    }
  });

  /* The coarse of the two answers, named once: it is what every stored point's `byCat` is
     written with, and it is deliberately blind to the kind. */
  it('files an account by its type alone for the stored history', () => {
    for (const type of ACCOUNT_TYPES) {
      for (const realEstateKind of [null, ...REAL_ESTATE_KINDS]) {
        const account = { type, realEstateKind };
        expect(storedCategoryOf(account), type).toBe(storedCategoryOf({ type }));
      }
      expect(STORED_CATEGORIES, type).toContain(storedCategoryOf({ type }));
    }
    expect(storedCategoryOf({ type: 'real_estate' })).toBe('immobilier');
    expect(storedCategoryOf({ type: 'nonsense' })).toBe('autre');
  });

  /**
   * Whether a figure may be read off the stored net-worth points for a filter.
   *
   * Asked of the reader's own accounts and not of the category names, because that is the
   * question: the two groupings differ on one shape, so a stored point answers for
   * `papier` and for `immobilier` exactly while the reader holds no share of paper real
   * estate. Hold one and neither word means what the breakdown means by it, `papier` is
   * a key those points have never carried, `immobilier` is the walls plus that share.
   */
  it('says when the stored points cannot answer for a filter', () => {
    const walls = { type: 'real_estate', realEstateKind: 'locatif' };
    const paper = { type: 'real_estate', realEstateKind: 'scpi' };
    const livret = { type: 'savings', realEstateKind: null };

    // A reader who holds no share: the stored `immobilier` band is exactly their walls,
    // and asking for it again would be a second opinion of a figure the history holds.
    expect(storedHistoryFits([walls, livret], ['immobilier'])).toBe(true);
    expect(storedHistoryFits([walls, livret], ['papier'])).toBe(true);
    expect(storedHistoryFits([walls, livret], ['livret'])).toBe(true);

    // A reader who holds one: neither of the two words can be read off those points.
    expect(storedHistoryFits([walls, paper, livret], ['papier'])).toBe(false);
    expect(storedHistoryFits([walls, paper, livret], ['immobilier'])).toBe(false);
    expect(storedHistoryFits([walls, paper, livret], ['immobilier', 'livret'])).toBe(false);
    // And every filter that names neither is untouched by their share.
    expect(storedHistoryFits([walls, paper, livret], ['livret'])).toBe(true);
    for (const key of ACCOUNT_CATEGORIES) {
      if (key === 'papier' || key === 'immobilier') continue;
      expect(storedHistoryFits([walls, paper, livret], [key]), key).toBe(true);
    }
  });

  it('covers every asset class, category and account type in every locale', () => {
    for (const locale of LOCALES) {
      for (const c of ASSET_CLASSES) {
        expect(assetClassLabel(c, locale), `${c}/${locale}`).not.toBe(c);
        expect(assetClassPhrase(c, locale), `${c}/${locale}`).not.toBe(c);
      }
      for (const type of ACCOUNT_TYPES) {
        expect(accountTypeLabel(type, locale), `${type}/${locale}`).not.toBe(type);
        const category = storedCategoryOf({ type });
        expect(categoryLabel(category, locale), `${category}/${locale}`).not.toBe(category);
      }
    }
  });
});

/**
 * Which scopes can be asked for a return, and which cannot.
 *
 * The predicate decides whether a screen may divide a rise by anything at all. Getting
 * it wrong in one direction hides a real performance; in the other it prints a passbook's
 * savings as a market gain, which is the defect it exists for. So the answer is pinned
 * account type by account type and category by category, and the tests name the eleven
 * and the nine rather than looping over the list they are derived from.
 */
describe('the scopes whose money in and out is dated', () => {
  it('answers yes for the four types a dated lot can live on', () => {
    for (const type of ['pea', 'av', 'cto', 'crypto_wallet']) {
      expect(recordsDatedFlows(type), type).toBe(true);
    }
  });

  it('answers no for the seven that carry a balance somebody typed', () => {
    for (const type of [
      'checking',
      'savings',
      'crowdlending',
      'real_estate',
      'loan',
      'object',
      'other',
    ]) {
      expect(recordsDatedFlows(type), type).toBe(false);
    }
    // Covers every type the app files, so a twelfth added to ACCOUNT_TYPES without a
    // line here reddens this rather than quietly joining one of the two families.
    expect(ACCOUNT_TYPES).toHaveLength(11);
  });

  it('answers no to a type nobody has ever mapped', () => {
    expect(recordsDatedFlows('nonsense')).toBe(false);
    expect(categoryRecordsDatedFlows('nonsense')).toBe(false);
  });

  it('answers for a category only when every account filed in it answers yes', () => {
    // investissement is pea, av and cto: three yeses, so the category is one.
    expect(categoryRecordsDatedFlows('investissement')).toBe(true);
    expect(categoryRecordsDatedFlows('crypto')).toBe(true);
    for (const key of ['courant', 'livret', 'crowdlending', 'immobilier', 'passif', 'objets']) {
      expect(categoryRecordsDatedFlows(key), key).toBe(false);
    }
  });
});

/**
 * The bands of a safety reserve, which two screens can easily draw differently.
 *
 * A goals page reading `< 3` exposed and `> 9` ample, against an advice service reading
 * `< 3` a warning and `> 18` an observation, matches on the floor by coincidence and
 * shows the reader both verdicts. The bounds here are the sourced ones: the course puts
 * the intermediate reserve at "3 to 9 months", and 18 comes from none of its three
 * ranges.
 */
describe('cushionBand', () => {
  it('warns under three months', () => {
    expect(cushionBand(0)).toBe('exposed');
    expect(cushionBand(2.9)).toBe('exposed');
  });

  // Both boundaries fall inside the covered band rather than outside it, which is what
  // "3 to 9 months" says. The numbers the course names, written out: read back off the
  // constants these two lines would restate whatever the constants happened to say and
  // could never redden, which is the opposite of pinning them so a reworded message
  // cannot move them by accident.
  it('puts a whole three and a whole nine in the covered band', () => {
    expect(cushionBand(3)).toBe('serene');
    expect(cushionBand(9)).toBe('serene');
  });

  it('calls a reserve past nine months ample rather than a problem', () => {
    expect(cushionBand(9.1)).toBe('ample');
    // Twelve is where the goals page's own slider stops, so it is the last figure that
    // side can ever ask about; fifteen and beyond only the advice service reaches.
    expect(cushionBand(12)).toBe('ample');
    expect(cushionBand(15)).toBe('ample');
    // The ceiling that had no source: eighteen months is not a fourth band.
    expect(cushionBand(18)).toBe('ample');
    expect(cushionBand(99)).toBe('ample');
  });
});

/**
 * The third scale on this page, and the only one about a project rather than a reserve.
 *
 * A goal holds two halves nothing compared until now: a rhythm, which projects a landing
 * month, and a date, which the reader set. The subtraction is the whole rule, and the one
 * threshold in it is the width of the middle band.
 *
 * The slack is read in whole months because both its terms are: a projection counts
 * contributions and a horizon counts months. So a band of 2.4 months is crossed between a
 * slack of 2 and a slack of 3, and the tests below pick horizons whose band falls on a
 * whole month, where the comparison can be pinned rather than approached.
 */
describe('goalTrajectory', () => {
  it('is on time while the landing month keeps more than a tenth of the horizon ahead', () => {
    // Twenty months of horizon: a tenth of it is exactly two.
    expect(goalTrajectory(18, 20, 20)).toBe('onTime');
    expect(goalTrajectory(1, 20, 20)).toBe('onTime');
    // The money is already there and the date is years off: the widest slack there is.
    expect(goalTrajectory(1, 240, 240)).toBe('onTime');
  });

  it('is close from the last tenth of the horizon down to the date itself', () => {
    // A slack of two is the band itself and stays on time; nineteen months leaves one.
    expect(goalTrajectory(19, 20, 20)).toBe('close');
    // Landing in the very month of the date is the thinnest margin that still lands.
    expect(goalTrajectory(20, 20, 20)).toBe('close');
  });

  it('is behind from the first month past the date', () => {
    expect(goalTrajectory(21, 20, 20)).toBe('behind');
    expect(goalTrajectory(60, 20, 20)).toBe('behind');
  });

  /**
   * The band is a share and not a count, which is the whole reason it is a share: four
   * months of slack is comfortable on a two-year plan and thin on a twenty-year one, and
   * a fixed three months would have called both the same thing.
   */
  it('reads the same slack differently on a short plan and on a long one', () => {
    expect(goalTrajectory(20, 24, 24)).toBe('onTime');
    expect(goalTrajectory(236, 240, 240)).toBe('close');
  });

  /**
   * The months left and the horizon are two different numbers on any goal that was not
   * set this month, and the slack is read on the first of them: a four-year plan made a
   * year ago has three years left, and reading the horizon would credit it with the year
   * it has already spent.
   */
  it('counts the months left, and scales them on the horizon', () => {
    // Thirty-six months left of a forty-eight month plan, a landing in forty: past the
    // date, behind. The same figures with the horizon mistaken for the months left would
    // have read a slack of eight and called it on time.
    expect(goalTrajectory(40, 36, 48)).toBe('behind');
    expect(goalTrajectory(40, 48, 48)).toBe('onTime');
  });
});

/**
 * The other scale: a reserve against the months its reader asked to hold.
 *
 * It lived in the web app, where the Synthèse tile was the only screen reading a cushion
 * this way. The cushion card and the advice service read `cushionBand` instead, so a
 * reader who stated a target was judged against the course's fixed three to nine, an
 * answer to a question they had not asked. The scale moved here unchanged so the three
 * screens share one, the way they already share the bands above.
 */
describe('emergencyFundStatus', () => {
  it('reads a reserve against the target, not against the course', () => {
    // Ten months covered. Against the course's range that is ample, well past nine; but
    // a reader who asked for twelve is not there yet, and this is the whole defect.
    expect(cushionBand(10)).toBe('ample');
    expect(emergencyFundStatus(10, 12)).toBe('ok');
    // The same ten months against a six-month target, which that reader has met.
    expect(emergencyFundStatus(10, 6)).toBe('good');
  });

  it('sorts a covered reserve by the share of the target it holds', () => {
    // Six months covered for a target of three: the target is behind them.
    expect(emergencyFundStatus(6, 3)).toBe('good');
    // Of ten: six months are 60 % of the target, the exact edge of the 'ok' step.
    expect(emergencyFundStatus(6, 10)).toBe('ok');
    // Of twelve: six months are only 50 %, under the edge, so short.
    expect(emergencyFundStatus(6, 12)).toBe('low');
    // A target met to the month stays met.
    expect(emergencyFundStatus(3, 3)).toBe('good');
  });
});

/**
 * The window a figure may be stated for, which the shape of a day never said anything
 * about. Its two halves cost the two worst silent writes the import surface had: a
 * `2026-02-31` rolling forward to the 3rd of March without a word, and a balance dated in
 * the year 2999 staying the newest the account held for ever.
 */
describe('the days a figure may be stated for', () => {
  const noon = new Date('2026-06-15T12:00:00.000Z');

  it('takes today, yesterday and tomorrow', () => {
    for (const day of ['2026-06-15', '2026-06-14', '2026-06-16', '1900-01-01']) {
      expect(isStatableDay(day, noon), day).toBe(true);
    }
  });

  it('refuses a day the calendar has not', () => {
    for (const day of ['2026-02-31', '2026-13-45', '2025-02-29', 'hier', '']) {
      expect(isStatableDay(day, noon), day).toBe(false);
    }
  });

  it('refuses a day beyond tomorrow, and one before the floor', () => {
    for (const day of ['2026-06-17', '2999-01-01', '1899-12-31', '1066-10-14']) {
      expect(isStatableDay(day, noon), day).toBe(false);
    }
  });

  /**
   * ONE DAY OF TOLERANCE, and it is the whole point of the ceiling. Local offsets run
   * from UTC-12 to UTC+14, so a reader's own day is at most one ahead of the UTC day:
   * accepting up to tomorrow cannot refuse a day somebody is living in.
   */
  it('names tomorrow in UTC, whatever hour of the day it is asked', () => {
    expect(latestStatableDay(new Date('2026-06-15T00:00:00.000Z'))).toBe('2026-06-16');
    expect(latestStatableDay(new Date('2026-06-15T23:59:59.999Z'))).toBe('2026-06-16');
    // Across a month end, and a leap day, where adding a day is not adding one to a number.
    expect(latestStatableDay(new Date('2026-12-31T22:00:00.000Z'))).toBe('2027-01-01');
    expect(latestStatableDay(new Date('2024-02-28T10:00:00.000Z'))).toBe('2024-02-29');
  });
});

describe('monthsToCover', () => {
  it('rounds a part-month of saving up', () => {
    expect(monthsToCover('1000', '300', 'month')).toBe(4);
    expect(monthsToCover('900', '300', 'month')).toBe(3);
  });

  // 52 weeks of 100 is 5 200 a year, 433.33 a month: rounding the month to the cent first
  // would move the answer.
  it('converts every rhythm over a year, without rounding a month first', () => {
    expect(monthsToCover('5200', '100', 'week')).toBe(12);
    expect(monthsToCover('3000', '1000', 'quarter')).toBe(9);
    expect(monthsToCover('1200', '1200', 'year')).toBe(12);
  });

  it('has no date for a rhythm of nothing', () => {
    expect(monthsToCover('1000', '0', 'month')).toBeNull();
    expect(monthsToCover('1000', '-50', 'month')).toBeNull();
  });
});
