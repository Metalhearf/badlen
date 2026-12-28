// @vitest-environment node
// Nothing here renders: the claim is about what two glossary entries say, and the locale
// bundles say it without a browser.
import { describe, expect, it } from 'vitest';
import { yearFigureValues } from '../lib/yearFigures';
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
 * The two places in the glossary that restate the tax table as bare numbers.
 *
 * The rates live once, in `packages/shared/src/tax.ts`, and everything that computes reads
 * them from there; the course and these two sentences cite them through
 * `lib/yearFigures.ts`. The sentences are read here once the figures are filled in, so a
 * placeholder naming the wrong figure fails.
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

const definitionOf = (bundle: typeof fr | typeof en, term: string, locale: Locale): string => {
  const entry = bundle.glossary.list.find((e) => e.term === term);
  expect(entry, `glossary entry "${term}" is gone`).toBeDefined();
  const fig = yearFigureValues(locale) as Record<string, string>;
  return entry!.def.replace(/\{\{fig\.(\w+)\}\}/g, (_, key: string) => fig[key] ?? '');
};

describe('the tax table in the glossary', () => {
  for (const [lang, bundle] of LANGUAGES) {
    const pct = (value: number) => formatPct(value, { locale: lang });

    it(`states the flat rate and its two shares the code applies, in ${lang}`, () => {
      const def = definitionOf(bundle, GLOSSARY_TERM.flatTax[lang], lang);
      // The whole rate, then the two terms it is the sum of: adding one term to the table
      // without adding it to the sum was the failure mode this branch set out to close.
      expect(def).toContain(pct(taxRateOnGains(DEFAULT_TAX_RATES, false)));
      expect(def).toContain(pct(DEFAULT_TAX_RATES.incomePct));
      expect(def).toContain(pct(DEFAULT_TAX_RATES.socialPct));
      expect(def).toContain(pct(defaultTaxRates('av').socialPct));
    });

    it(`states the social levies the code applies, and the year they are those of, in ${lang}`, () => {
      const def = definitionOf(bundle, GLOSSARY_TERM.socialLevies[lang], lang);
      expect(def).toContain(pct(DEFAULT_TAX_RATES.socialPct));
      expect(def).toContain(pct(defaultTaxRates('av').socialPct));
      expect(def).toContain(String(TAX_RATES_YEAR));
    });
  }
});
