// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COURSE_OUTLINE } from './courseOutline';
import { fromLegacy, LEGACY_SECTIONS, questionId, RETIRED, upgrade } from './courseLegacy';

const LOCALES = join(__dirname, '..', 'i18n', 'locales');
type Chapter = { slug: string; lessons: { id: string; quiz: { answer: number }[] }[] };
const chaptersOf = (locale: string): Chapter[] =>
  (
    JSON.parse(readFileSync(join(LOCALES, locale, 'course.json'), 'utf8')) as {
      chapters: Chapter[];
    }
  ).chapters;
const live = new Set(COURSE_OUTLINE.flatMap((c) => c.lessons));
const answerOf = (locale: string, question: string) => {
  const [lesson, index] = question.split('#');
  return chaptersOf(locale)
    .flatMap((c) => c.lessons)
    .find((l) => l.id === lesson)?.quiz[Number(index)]?.answer;
};

describe('the frozen tables', () => {
  it('name every old section once, each still a lesson or retired', () => {
    expect(Object.keys(LEGACY_SECTIONS)).toEqual(COURSE_OUTLINE.map((c) => c.slug));
    for (const ids of Object.values(LEGACY_SECTIONS)) {
      expect(ids).toHaveLength(6);
      for (const id of ids) expect(live.has(id) || id in RETIRED, id).toBe(true);
    }
  });

  it.each(['fr', 'en'])('hand every retired lesson to live ones, answers matching %s', (locale) => {
    for (const [id, r] of Object.entries(RETIRED)) {
      expect(live.has(id), id).toBe(false);
      for (const to of r.lessons) expect(live.has(to), `${id} → ${to}`).toBe(true);
      for (const q of r.questions) expect(answerOf(locale, q.to), q.to).toBe(q.right);
    }
  });
});

describe('converting progress stored by section', () => {
  // Every section read and every question right, with the answer key the old course had
  // for each chapter rewritten since.
  const OLD_ANSWERS: Record<string, number[][]> = {
    'arithmetique-du-long-terme': [
      [1, 0],
      [2, 1],
      [0, 2],
      [0, 2],
      [1, 2],
      [0, 1],
    ],
    'risque-horizon-allocation': [
      [0, 2],
      [1, 2],
      [0, 2],
      [1, 0],
      [1, 0],
      [1, 0],
    ],
    'marches-cotes-propriete-et-creance': [
      [2, 0],
      [1, 2],
      [0, 1],
      [2, 0],
      [1, 2],
      [0, 1],
    ],
    'supports-et-enveloppes': [
      [1, 2],
      [0, 2],
      [1, 0],
      [2, 1],
      [0, 2],
      [1, 0],
    ],
    'immobilier-et-credit': [
      [1, 2],
      [0, 1],
      [1, 0],
      [1, 0],
      [2, 1],
      [2, 0],
    ],
    'actifs-numeriques-non-cote-tangibles': [
      [1, 2],
      [0, 2],
      [1, 0],
      [2, 1],
      [0, 2],
      [1, 0],
    ],
    'impot-du-foyer-et-transmission': [
      [0, 2],
      [2, 1],
      [1, 2],
      [1, 0],
      [2, 1],
      [1, 0],
    ],
    'flux-reserve-et-discipline': [
      [1, 2],
      [0, 1],
      [2, 0],
      [2, 0],
      [2, 0],
      [1, 0],
    ],
  };
  const everything = () => {
    const read: Record<string, number[]> = {};
    const quiz: Record<string, Record<string, (number | null)[]>> = {};
    for (const c of chaptersOf('fr')) {
      read[c.slug] = [0, 1, 2, 3, 4, 5];
      quiz[c.slug] = Object.fromEntries(
        [0, 1, 2, 3, 4, 5].map((si) => [
          String(si),
          OLD_ANSWERS[c.slug]?.[si] ?? c.lessons[si]!.quiz.map((q) => q.answer),
        ]),
      );
    }
    return { read, quiz };
  };

  it('loses no lesson and no right answer', () => {
    const { read, quiz } = everything();
    const p = fromLegacy(read, quiz);
    expect(new Set(p.done)).toEqual(live);
    for (const c of chaptersOf('fr')) {
      for (const l of c.lessons) {
        l.quiz.forEach((q, qi) => {
          const id = questionId(l.id, qi);
          // A new lesson no old question pointed at starts unanswered; every other is right.
          const pointed = Object.values(RETIRED).some((r) => r.questions.some((x) => x.to === id));
          if (!(c.slug in OLD_ANSWERS) || pointed) {
            expect(p.answers[id], id).toBe(q.answer);
          }
        });
      }
    }
  });

  it('carries a section read into each lesson that replaced it, and no further', () => {
    const p = fromLegacy(
      { 'arithmetique-du-long-terme': [0], 'flux-reserve-et-discipline': [2] },
      {},
    );
    expect(p.done.sort()).toEqual(
      [
        'combler-l-ecart',
        'interets-composes',
        'livrets-d-abord',
        'projet-date',
        'regle-des-72',
        'reserve-de-precaution',
        'reserve-trop-grosse',
        'support-de-reserve',
        'versements-reguliers',
      ].sort(),
    );
  });

  it('counts a question right only once every old question behind it was', () => {
    const half = fromLegacy({}, { 'arithmetique-du-long-terme': { '5': [0, 2] } });
    expect(half.answers['prime-de-risque#0']).toBeUndefined();
    const whole = fromLegacy({}, { 'arithmetique-du-long-terme': { '5': [0, 1] } });
    expect(whole.answers['prime-de-risque#0']).toBe(
      RETIRED['prime-de-risque-et-rendement-attendu']!.questions[0]!.right,
    );
  });

  it('drops a wrong pick rather than carry it onto a new question', () => {
    const p = fromLegacy({}, { 'flux-reserve-et-discipline': { '1': [2, null] } });
    expect(p.answers).toEqual({});
  });

  it('drops what never existed', () => {
    expect(fromLegacy({ 'pas-un-chapitre': [0], 'immobilier-et-credit': [9] }, {})).toEqual({
      done: [],
      answers: {},
      reviews: {},
    });
  });
});

describe('upgrading stored lesson progress', () => {
  it('moves a review off a retired question, and changes nothing twice', () => {
    const once = upgrade({
      done: ['la-duree-en-exposant'],
      answers: {},
      reviews: { 'la-duree-en-exposant#1': { step: 1, due: '2026-11-02' } },
    });
    expect(once.reviews).toEqual({ 'versements-reguliers#0': { step: 1, due: '2026-11-02' } });
    expect(upgrade(once)).toEqual(once);
  });

  it('keeps ids named like an object member as they are', () => {
    const stored = {
      done: ['constructor', 'toString'],
      answers: { 'constructor#0': 1 },
      reviews: { 'constructor#0': { step: 1, due: '2026-11-02' } },
    };
    expect(upgrade(stored)).toEqual(stored);
  });
});
