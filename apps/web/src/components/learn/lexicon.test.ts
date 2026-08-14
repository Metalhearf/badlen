// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import { CONCEPT_VOCABULARY, conceptOfTermSlug, conceptVocabulary } from './lexicon';
import { termSlug } from './crossRefs';
import learnFr from '../../i18n/locales/fr/learn.json';
import learnEn from '../../i18n/locales/en/learn.json';

const LOCALES = [
  { lng: 'fr', learn: learnFr, at: 0 },
  { lng: 'en', learn: learnEn, at: 1 },
] as const;

const terms = (learn: typeof learnFr) => learn.glossary.list.map((e) => e.term);

describe('the vocabulary filed under the concept cards', () => {
  /**
   * The assertion the whole merge rests on. The glossary tab is gone and its sixty rows
   * now live under the cards, so the only thing standing between a term and silent
   * disappearance is this: every word of `learn.glossary.list`, in both languages, is
   * named exactly once in `CONCEPT_VOCABULARY`. Add a term to the locale file and forget
   * this one, and the definition would still answer on hover in a chapter while having no
   * page at all to be found on.
   */
  it('files every term of both languages, exactly once', () => {
    for (const { lng, learn, at } of LOCALES) {
      const filed = CONCEPT_VOCABULARY.flat().map((pair) => pair[at]);
      expect(filed.length, `duplicate or missing in ${lng}`).toBe(new Set(filed).size);
      expect([...filed].sort(), lng).toEqual([...terms(learn)].sort());
    }
  });

  /** A card index nobody wrote a card for would render a vocabulary attached to nothing. */
  it('files nothing under a card that does not exist', () => {
    for (const { lng, learn } of LOCALES) {
      expect(CONCEPT_VOCABULARY.length, lng).toBe(learn.concepts.list.length);
    }
    expect(CONCEPT_VOCABULARY.every((group) => group.length > 0)).toBe(true);
  });

  /**
   * The pair is its own integrity anchor: retitling a term in one locale file and not in
   * the other would leave the card full in one language and short in the other, and the
   * test above is what catches it. This one states the consequence the page depends on,
   * which is that the two languages describe the same partition.
   */
  it('gives the two languages the same shape', () => {
    expect(CONCEPT_VOCABULARY.map((group) => group.length)).toEqual(
      CONCEPT_VOCABULARY.map((group) => group.filter((pair) => pair[0] && pair[1]).length),
    );
    expect(conceptVocabulary(4, 'fr')).toContain('Assurance-vie');
    expect(conceptVocabulary(4, 'en')).toContain('Life insurance');
    expect(conceptVocabulary(4, 'en-GB')).toContain('Life insurance');
  });

  /**
   * The landing a cross reference and an old bookmark both need. The slug travels in the
   * language of whoever copied the link, so both wordings have to answer, and a slug
   * nobody has ever filed has to answer nothing rather than the first card.
   */
  it('finds the card a term is filed under, from either language of the link', () => {
    expect(conceptOfTermSlug(termSlug('Taux de retrait'))).toBe(10);
    expect(conceptOfTermSlug(termSlug('Withdrawal rate'))).toBe(10);
    expect(conceptOfTermSlug('assurance-vie')).toBe(4);
    expect(conceptOfTermSlug('life-insurance')).toBe(4);
    expect(conceptOfTermSlug('un-terme-qui-n-existe-pas')).toBeUndefined();
  });

  /**
   * Every term of both languages is reachable by the slug a link carries. `termSlug` is
   * already proved injective per language by `crossRefs.test.ts`; what is checked here is
   * that the lookup really covers the whole list rather than the entries someone thought
   * to link.
   */
  it('answers to the slug of every term of both languages', () => {
    for (const { lng, learn } of LOCALES) {
      for (const term of terms(learn)) {
        expect(conceptOfTermSlug(termSlug(term)), `${term} in ${lng}`).not.toBeUndefined();
      }
    }
  });
});
