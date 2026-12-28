// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { HCSF_MAX_DEBT_RATIO_PCT, type Locale } from '@badlen/shared';
import { yearFigureValues } from '../lib/yearFigures';
import fr from './locales/fr/learn.json';
import en from './locales/en/learn.json';

/**
 * The glossary line that cites the HCSF ceiling as `{{fig.debtRatio}}`, read once the
 * year's figures are filled in, held to `HCSF_MAX_DEBT_RATIO_PCT`.
 */
const GLOSSARY_TERM = { fr: "Taux d'effort", en: 'Effort ratio (debt to income)' };

const definitionOf = (bundle: typeof fr | typeof en, term: string, locale: Locale): string => {
  const entry = bundle.glossary.list.find((e) => e.term === term);
  expect(entry, `glossary entry "${term}" is gone`).toBeDefined();
  const fig = yearFigureValues(locale) as Record<string, string>;
  return entry!.def.replace(/\{\{fig\.(\w+)\}\}/g, (_, key: string) => fig[key] ?? '');
};

describe('the HCSF ceiling in the glossary', () => {
  it('states the ceiling the code applies, in both languages', () => {
    expect(definitionOf(fr, GLOSSARY_TERM.fr, 'fr')).toContain(`${HCSF_MAX_DEBT_RATIO_PCT}\u202f%`);
    expect(definitionOf(en, GLOSSARY_TERM.en, 'en')).toContain(`${HCSF_MAX_DEBT_RATIO_PCT}%`);
  });
});
