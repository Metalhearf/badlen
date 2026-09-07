// @vitest-environment node
// Nothing here renders: the claim is about what two glossary entries say, and the locale
// bundles say it without a browser.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TAX_RATES,
  TAX_RATES_YEAR,
  defaultTaxRates,
  formatPct,
  taxRateOnGains,
  type Locale,
} from '@badlen/shared';
import fr from './locales/fr/learn.json';
import en from './locales/en/learn.json';

/**
 * The two places in the Learn content that restate the tax table as bare numbers.
 *
 * The locale bundles are an owned content contract: i18next consumes them as they are
 * written, and `glossary.list` is an array of `{ term, def, aliases }` entries the
 * glossary screen renders. Each entry is found by its `term`, which is the key readers
 * and translators know it by, and the assertion is about what its `def` claims -- the
 * rates a holder is taxed at -- not about where the sentence sits in the file.
 *
 * Why they are pinned rather than interpolated: the rates now live once, in
 * `packages/shared/src/tax.ts`, and everything that computes reads them from there. These
 * sentences cannot, because the Learn content is rendered as plain strings and giving the
 * glossary renderer an interpolation mechanism for two lines is machinery nobody asked
 * for. So the divergence is made loud instead: move a rate in the table without moving
 * these sentences and this test reddens.
 *
 * Where the line is drawn, deliberately, and it is the line `hcsfCeiling.test.ts` drew
 * first: **a paragraph that teaches is not pinned; a bare restatement of the figures is.**
 * The chapter bodies of `learn.json` and the tax chapters of `course.json`, in both
 * languages, are NOT pinned -- they explain what the prélèvement forfaitaire unique is,
 * how it came to be what it is and what the CSG, the CRDS and the prélèvement de
 * solidarité each contribute, which is prose about a rule rather than an instance of a
 * number. That is an accepted residue: a reader who moves a rate still has to read those
 * paragraphs themselves. The two entries below teach nothing -- they recite the four
 * figures of the table with no history around them -- so they are held here.
 *
 * Every expected string is derived from the shared table. Writing "18,6" out here would
 * make this test one more copy of the barème rather than a guard on the only one.
 */
const GLOSSARY_TERM = {
  flatTax: { fr: 'PFU / flat tax', en: 'Flat tax' },
  socialLevies: { fr: 'Prélèvements sociaux', en: 'Social levies' },
};

const LANGUAGES: readonly (readonly [Locale, typeof fr | typeof en])[] = [
  ['fr', fr],
  ['en', en],
];

const definitionOf = (bundle: typeof fr | typeof en, term: string): string => {
  const entry = bundle.glossary.list.find((e) => e.term === term);
  expect(entry, `glossary entry "${term}" is gone`).toBeDefined();
  return entry!.def;
};

describe('the tax table in the glossary', () => {
  for (const [lang, bundle] of LANGUAGES) {
    const pct = (value: number) => formatPct(value, { locale: lang });

    it(`states the flat rate and its two shares the code applies, in ${lang}`, () => {
      const def = definitionOf(bundle, GLOSSARY_TERM.flatTax[lang]);
      // The whole rate, then the two terms it is the sum of: adding one term to the table
      // without adding it to the sum was the failure mode this branch set out to close.
      expect(def).toContain(pct(taxRateOnGains(DEFAULT_TAX_RATES, false)));
      expect(def).toContain(pct(DEFAULT_TAX_RATES.incomePct));
      expect(def).toContain(pct(DEFAULT_TAX_RATES.socialPct));
      expect(def).toContain(pct(defaultTaxRates('av').socialPct));
    });

    it(`states the social levies the code applies, and the year they are those of, in ${lang}`, () => {
      const def = definitionOf(bundle, GLOSSARY_TERM.socialLevies[lang]);
      expect(def).toContain(pct(DEFAULT_TAX_RATES.socialPct));
      expect(def).toContain(pct(defaultTaxRates('av').socialPct));
      expect(def).toContain(String(TAX_RATES_YEAR));
    });
  }
});
