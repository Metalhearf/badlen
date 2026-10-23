// @vitest-environment node
// Nothing here renders: the claim is about what one glossary entry says, and the locale
// bundle says it without a browser.
import { describe, expect, it } from 'vitest';
import { HCSF_MAX_DEBT_RATIO_PCT } from '@badlen/shared';
import fr from './locales/fr/learn.json';
import en from './locales/en/learn.json';

/**
 * The one place in the Learn content that restates the HCSF ceiling as a bare number.
 *
 * The ceiling lives once, in `HCSF_MAX_DEBT_RATIO_PCT`, and the screens that apply it read
 * it from there. This sentence cannot: the Learn content is rendered as plain strings, and
 * an interpolation mechanism for one glossary line is machinery nobody asked for. So the
 * divergence is made loud instead.
 *
 * The teaching paragraphs are NOT pinned: they are prose about a rule rather than an
 * instance of a number, which is an accepted residue and not an oversight.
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
