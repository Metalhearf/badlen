import { describe, it, expect } from 'vitest';
import {
  categoryRecordsDatedFlows,
  recordsDatedFlows,
  accountAssetClass,
  accountTypeLabel,
  ACCOUNT_CATEGORY,
  ASSET_CLASSES,
  assetClassLabel,
  assetClassPhrase,
  accountCategoryOf,
  categoryLabel,
  contributionCapEur,
  CONTRIBUTION_CAP_EUR,
  cushionBand,
  foldForSearch,
  hasCashPocket,
  isLiabilityAccount,
  transactionSearchText,
  ACCOUNT_TYPES,
} from './domain.js';
import { LOCALES } from './locale.js';

/**
 * The fold both searches of this application compare through: the operations, whose stored
 * `searchText` column is written with it, and the Learn area, whose vocabulary is filtered
 * with it. Proved here rather than on either side, because the property that matters is
 * the one they share, and because the migration that repairs the stored column leans on
 * the shape of the function rather than on its output.
 */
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
 * Crowdlending is money lent at interest, so it files under `bonds` and not under
 * `real_estate`, where it sat until this pass. The two views of the same money used to
 * disagree out loud: the allocation by asset class filed a crowdlending line under
 * property, while the ring by category already drew it in the bonds hue
 * (`CATEGORY_COLOR` in the web app). What the class answers is a risk question, and the
 * risk of a crowdlending line is a borrower defaulting, not a property market falling.
 *
 * The category is untouched: `crowdlending` stays its own bucket, so a reader who wants
 * to see it apart still can. Only the coarser view merges it, and it now merges it with
 * the other lending.
 */
describe('crowdlending as an asset class', () => {
  it('files under bonds, not under real estate', () => {
    expect(accountAssetClass('crowdlending')).toBe('bonds');
  });

  it('leaves real estate to property alone', () => {
    expect(accountAssetClass('real_estate')).toBe('real_estate');
  });

  it('keeps its own category, so the finer view still separates the two', () => {
    expect(ACCOUNT_CATEGORY.crowdlending).toBe('crowdlending');
    expect(ACCOUNT_CATEGORY.real_estate).toBe('immobilier');
  });

  /** Neither label names the other thing any more, in either language. */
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
    expect(ACCOUNT_CATEGORY.object).toBe('objets');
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
   * `ACCOUNT_CATEGORY` answers from the type alone, so a share of paper real estate was
   * filed with the walls and counted with them. This is the refinement, and the label it
   * needs is asserted with the others below -- a key with no label is a category that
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
    for (const type of Object.keys(ACCOUNT_CATEGORY)) {
      if (type === 'real_estate') continue;
      expect(accountCategoryOf({ type, realEstateKind: 'scpi' }), type).toBe(
        ACCOUNT_CATEGORY[type],
      );
    }
    expect(accountCategoryOf({ type: 'nonsense' })).toBe('autre');
  });

  it('covers every asset class, category and account type in every locale', () => {
    for (const locale of LOCALES) {
      for (const c of ASSET_CLASSES) {
        expect(assetClassLabel(c, locale), `${c}/${locale}`).not.toBe(c);
        expect(assetClassPhrase(c, locale), `${c}/${locale}`).not.toBe(c);
      }
      for (const type of Object.keys(ACCOUNT_CATEGORY)) {
        expect(accountTypeLabel(type, locale), `${type}/${locale}`).not.toBe(type);
        const category = ACCOUNT_CATEGORY[type]!;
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
    // Covers every type the app files, so a twelfth added to ACCOUNT_CATEGORY without a
    // line here reddens this rather than quietly joining one of the two families.
    expect(Object.keys(ACCOUNT_CATEGORY)).toHaveLength(11);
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
 * The bands of a safety reserve, which two screens used to draw differently.
 *
 * The goals page read `< 3` exposed and `> 9` ample; the advice service read `< 3` a
 * warning and `> 18` an observation. The floor matched by coincidence, and the reader
 * saw both verdicts. The bounds kept are the sourced ones: the course puts the
 * intermediate reserve at "3 to 9 months", and the 18 came from none of its three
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
