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
 * The locale bundles are an owned content contract: i18next consumes them as they are
 * written, and `glossary.list` is an array of `{ term, def, aliases }` entries the
 * glossary screen renders. The entry is found by its `term`, which is the key readers and
 * translators know it by, and the assertion is about what its `def` claims -- the ceiling
 * a borrower is held to -- not about where the sentence sits in the file.
 *
 * Why it is pinned rather than interpolated: the ceiling now lives once, in
 * `HCSF_MAX_DEBT_RATIO_PCT`, and the two screens that apply it read it from there. This
 * sentence cannot, because the Learn content is rendered as plain strings and giving the
 * course renderer an interpolation mechanism for one glossary line is machinery nobody
 * asked for. So the divergence is made loud instead: move the constant without moving the
 * sentence and this test reddens.
 *
 * Where the line was drawn, deliberately: the teaching paragraphs -- the chapter body of
 * `learn.json` and the debt-ratio section of `course.json`, in both languages -- are NOT
 * pinned. They teach the norm with its 25-year term limit and the lenders' derogation
 * margin, which is a paragraph about a rule rather than an instance of a number, and
 * `packages/shared/src/external-rules.ts` makes the same argument for leaving them be.
 * That is an accepted residue, not an oversight: a reader who moves the ceiling still has
 * to read those paragraphs themselves.
 */
const GLOSSARY_TERM = { fr: "Taux d'effort", en: 'Effort ratio (debt to income)' };

const definitionOf = (bundle: typeof fr | typeof en, term: string): string => {
  const entry = bundle.glossary.list.find((e) => e.term === term);
  expect(entry, `glossary entry "${term}" is gone`).toBeDefined();
  return entry!.def;
};

describe('the HCSF ceiling in the glossary', () => {
  it('states the ceiling the code applies, in both languages', () => {
    const ceiling = `${HCSF_MAX_DEBT_RATIO_PCT} %`;
    expect(definitionOf(fr, GLOSSARY_TERM.fr)).toContain(ceiling);
    expect(definitionOf(en, GLOSSARY_TERM.en)).toContain(ceiling);
  });
});
