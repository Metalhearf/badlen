// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { HCSF_MAX_DEBT_RATIO_PCT } from '@badlen/shared';
import fr from './locales/fr/learn.json';
import en from './locales/en/learn.json';

/**
 * The one glossary line that restates the HCSF ceiling as a bare number, since Learn
 * content is plain strings: held to `HCSF_MAX_DEBT_RATIO_PCT`. The teaching prose about the
 * rule is not pinned.
 */
const GLOSSARY_TERM = { fr: "Taux d'effort", en: 'Effort ratio (debt to income)' };

const definitionOf = (bundle: typeof fr | typeof en, term: string): string => {
  const entry = bundle.glossary.list.find((e) => e.term === term);
  expect(entry, `glossary entry "${term}" is gone`).toBeDefined();
  return entry!.def;
};

describe('the HCSF ceiling in the glossary', () => {
  it('states the ceiling the code applies, in both languages', () => {
    const ceiling = `${HCSF_MAX_DEBT_RATIO_PCT}\u202f%`;
    expect(definitionOf(fr, GLOSSARY_TERM.fr)).toContain(ceiling);
    expect(definitionOf(en, GLOSSARY_TERM.en)).toContain(ceiling);
  });
});
