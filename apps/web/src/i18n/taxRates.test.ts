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
 * The rates live once, in `packages/shared/src/tax.ts`, and everything that computes reads
 * them from there. These sentences cannot: the Learn content is rendered as plain strings,
 * and an interpolation mechanism for two lines is machinery nobody asked for. So the
 * divergence is made loud instead.
 *
 * Where the line is drawn, and it is the line `hcsfCeiling.test.ts` drew first: **a
 * paragraph that teaches is not pinned; a bare restatement of the figures is.** The
 * teaching chapters are prose about a rule rather than an instance of a number, which is
 * an accepted residue.
 *
 * Every expected string is derived from the shared table, or this test would be one more
 * copy of the barème rather than a guard on the only one.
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
