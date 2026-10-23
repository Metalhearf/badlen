// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { describe, expect, it } from 'vitest';
import {
  CUSHION_INFLATION,
  CUSHION_RESERVE,
  MONTE_CARLO_SOURCES,
  conceptCrossRefs,
  courseCrossRefs,
  crossRefHref,
  crossRefLabel,
  glossaryCrossRefs,
  sectionAnchorId,
  termSlug,
  CONCEPT_CROSS_REFS,
  COURSE_CROSS_REFS,
  GLOSSARY_CROSS_REFS,
  type CrossRef,
} from './crossRefs';
import { TOOLS } from '../tools/registry';
import courseFr from '../../i18n/locales/fr/course.json';
import courseEn from '../../i18n/locales/en/course.json';
import learnFr from '../../i18n/locales/fr/learn.json';
import learnEn from '../../i18n/locales/en/learn.json';
import toolsFr from '../../i18n/locales/fr/tools.json';
import toolsEn from '../../i18n/locales/en/tools.json';

const LOCALES = [
  { lng: 'fr', course: courseFr, learn: learnFr, tools: toolsFr, at: 0 },
  { lng: 'en', course: courseEn, learn: learnEn, tools: toolsEn, at: 1 },
] as const;

const every = (): CrossRef[] => [
  ...Object.values(CONCEPT_CROSS_REFS).flat(),
  ...Object.values(COURSE_CROSS_REFS).flat(),
  ...GLOSSARY_CROSS_REFS.flatMap((e) => e.refs),
  // Read from the Objectifs page rather than from a Learn surface, and held to the same
  // anchor: a retitled section fails here instead of sending a reader to its neighbour.
  CUSHION_INFLATION,
  CUSHION_RESERVE,
  // What the Monte Carlo tab points back at, held to the same anchor as the rest.
  ...MONTE_CARLO_SOURCES,
];

const sectionTitle = (course: typeof courseFr, slug: string, index: number) =>
  course.chapters.find((c) => c.slug === slug)?.sections[index]?.title;

const terms = (learn: typeof learnFr) => learn.glossary.list.map((e) => e.term);

describe('learn to learn cross references', () => {
  // The reason the whole thing exists: the 4 % rule is covered on several surfaces and
  // none of them cited the others. The concept card was the most visible and the least
  // careful of them, so it is the one that has to point at the rest.
  it('connects the four surfaces that cover the 4 % rule', () => {
    const fromCard = conceptCrossRefs(10);
    expect(fromCard.map((r) => r.to)).toEqual(['course', 'glossary', 'glossary', 'tool']);
    expect(fromCard.map((r) => crossRefLabel(r, 'fr'))).toEqual([
      'Consommer le capital',
      'Taux de retrait',
      'Risque de séquence',
      "Votre patrimoine à l'épreuve des marchés",
    ]);

    // And the others point back, so no surface is a dead end.
    expect(
      courseCrossRefs('risque-horizon-allocation', 5).map((r) => crossRefLabel(r, 'fr')),
    ).toEqual([
      'Taux de retrait',
      'Risque de séquence',
      "Votre patrimoine à l'épreuve des marchés",
    ]);
    expect(glossaryCrossRefs('Taux de retrait').map((r) => crossRefLabel(r, 'fr'))).toEqual([
      'Consommer le capital',
      'Risque de séquence',
      "Votre patrimoine à l'épreuve des marchés",
    ]);
  });

  /**
   * The one reference that leaves the Learn area. The simulator lives under /outils
   * because it answers "what happens to my money if" from figures the reader sets, so
   * the lesson has to carry every way in to it: the section that states the rule, the
   * one on horizon and sequence, the concept card of the same name, and both terms.
   */
  it('offers the simulator wherever the 4 % rule or the sequence is named', () => {
    const monteCarlo = conceptCrossRefs(10)[3]!;
    expect(crossRefHref(monteCarlo, 'fr')).toBe('/outils/monte-carlo');
    // A route, so it stays the same path in English; only the label follows the reader.
    expect(crossRefHref(monteCarlo, 'en')).toBe('/outils/monte-carlo');
    expect(crossRefLabel(monteCarlo, 'en')).toBe('Your wealth tested against the markets');

    expect(courseCrossRefs('risque-horizon-allocation', 5).at(-1)).toBe(monteCarlo);
    expect(courseCrossRefs('risque-horizon-allocation', 3)).toEqual([monteCarlo]);
    expect(conceptCrossRefs(6)).toEqual([monteCarlo]);
    expect(glossaryCrossRefs('Sequence risk').map((r) => r.to)).toEqual([
      'course',
      'glossary',
      'tool',
    ]);

    // And the simulator is not a dead end either.
    expect(MONTE_CARLO_SOURCES.map((r) => crossRefLabel(r, 'fr'))).toEqual([
      'Consommer le capital',
      'Horizon, séquence et désensibilisation',
      'Risque de séquence',
    ]);
  });

  /**
   * The slug is the one part of a tool reference no locale check can catch: a typo
   * renders a chip that quietly lands on the simulators hub and its first calculator.
   */
  it('names a simulator the registry actually carries', () => {
    const slugs = TOOLS.map((tool) => tool.slug);
    for (const ref of every()) {
      if (ref.to !== 'tool') continue;
      expect(slugs, ref.slug).toContain(ref.slug);
    }
  });

  it('carries the 3 % nuance on the card, and does not copy the rest', () => {
    const card = learnFr.concepts.list[10]!;
    expect(card.title).toBe('La règle des 4\u202f%');
    expect(card.body).toContain('3\u202f%');
    expect(card.body).toContain('33 fois');
    expect(card.body).toContain('risque de séquence');
    // Named, not re-explained: the reason 3 % is safer stays in the glossary term the
    // card now points at, so there is one place to keep right.
    expect(card.body).not.toContain('ordre dans lequel');
    expect(learnEn.concepts.list[10]!.body).toContain('3\u202f%');
    expect(learnEn.concepts.list[10]!.body).toContain('33 times');
  });

  it('resolves to nothing for a passage that declares no reference', () => {
    expect(conceptCrossRefs(1)).toEqual([]);
    expect(courseCrossRefs('arithmetique-du-long-terme', 0)).toEqual([]);
    expect(glossaryCrossRefs('Taux de rendement interne')).toEqual([]);
  });

  it('finds a term reference by its wording in either language', () => {
    expect(glossaryCrossRefs('Withdrawal rate')).toHaveLength(3);
    expect(glossaryCrossRefs('Sequence risk')).toHaveLength(3);
  });

  // Keys and indices are positional, so retitling or reordering a passage has to fail
  // here rather than move a link onto its neighbour.
  it('keys still point at the passage each reference was written for', () => {
    for (const { lng, course, learn, tools, at } of LOCALES) {
      for (const ref of every()) {
        if (ref.to === 'course') {
          expect(sectionTitle(course, ref.chapter, ref.section), `${ref.chapter} in ${lng}`).toBe(
            ref.title[at],
          );
        } else if (ref.to === 'tool') {
          // A tool has no course title to anchor on, so its own heading is the anchor:
          // retitling the simulator fails here rather than leaving a link that lies.
          expect(tools.registry.monteCarlo.title, `monte carlo in ${lng}`).toBe(ref.title[at]);
        } else {
          expect(terms(learn), `${ref.term[at]} in ${lng}`).toContain(ref.term[at]);
        }
      }
      for (const [index, refs] of Object.entries(CONCEPT_CROSS_REFS)) {
        expect(learn.concepts.list[Number(index)], `concept ${index} in ${lng}`).toBeTruthy();
        expect(refs.length).toBeGreaterThan(0);
      }
      for (const entry of GLOSSARY_CROSS_REFS) {
        expect(terms(learn), `glossary key in ${lng}`).toContain(entry.term[at]);
      }
    }
  });

  it('reads the target in the language being read', () => {
    const [section, term] = [conceptCrossRefs(10)[0]!, conceptCrossRefs(10)[1]!];
    expect(crossRefLabel(section, 'en')).toBe('Spending the capital');
    expect(crossRefLabel(term, 'en')).toBe('Withdrawal rate');
    // i18next hands out tags like "en-GB" as well as "en".
    expect(crossRefLabel(term, 'en-GB')).toBe('Withdrawal rate');
    expect(crossRefLabel(term, 'fr')).toBe('Taux de retrait');
  });

  // Every user-visible path in this app is French and bookmarked. Only the fragment and
  // the query value follow the language, because they name content rather than a route.
  it('points at a French path, with a fragment that lands on the passage', () => {
    expect(crossRefHref(conceptCrossRefs(10)[0]!, 'fr')).toBe(
      '/apprendre/cours/risque-horizon-allocation#section-5',
    );
    expect(crossRefHref(conceptCrossRefs(10)[1]!, 'fr')).toBe(
      '/apprendre/concepts?terme=taux-de-retrait',
    );
    expect(crossRefHref(conceptCrossRefs(10)[1]!, 'en')).toBe(
      '/apprendre/concepts?terme=withdrawal-rate',
    );
    expect(sectionAnchorId(5)).toBe('section-5');
  });

  it('slugs a term into something a URL can carry', () => {
    expect(termSlug('Risque de séquence')).toBe('risque-de-sequence');
    expect(termSlug('Taux de retrait')).toBe('taux-de-retrait');
    expect(termSlug('PEA (Plan d’épargne en actions)')).toBe('pea-plan-d-epargne-en-actions');
  });

  // The slug is the identity a link lands on, so two terms sharing one would silently
  // send a reader to the wrong definition.
  it('gives every glossary term of both languages a distinct slug', () => {
    for (const { lng, learn } of LOCALES) {
      const slugs = terms(learn).map(termSlug);
      expect(new Set(slugs).size, `duplicate slug in ${lng}`).toBe(slugs.length);
      expect(slugs.every((s) => /^[a-z0-9-]+$/.test(s))).toBe(true);
    }
  });

  /**
   * The two links the safety cushion carries. The top band of its slider says part of
   * that savings could be better invested, and the under-funded case says the cushion
   * matters: both are claims this application already argues somewhere, so both point
   * at the passage rather than repeating it.
   */
  it('sends the cushion at the passages that argue its two messages', () => {
    expect(crossRefHref(CUSHION_INFLATION, 'fr')).toBe(
      '/apprendre/cours/arithmetique-du-long-terme#section-1',
    );
    expect(crossRefHref(CUSHION_RESERVE, 'fr')).toBe(
      '/apprendre/cours/flux-reserve-et-discipline#section-2',
    );
    expect(crossRefLabel(CUSHION_RESERVE, 'en')).toBe('The precautionary reserve');
  });

  it('translates its own wording in both languages', () => {
    for (const { learn } of LOCALES) {
      expect(learn.crossRef.label).toBeTruthy();
      expect(learn.crossRef.openSection).toContain('{{title}}');
      expect(learn.crossRef.openTerm).toContain('{{title}}');
    }
  });
});
