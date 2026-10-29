import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import i18n from '../../i18n';
import {
  answerQuestion,
  completeLesson,
  resetCourseProgress,
  useProgress,
  type Progress,
} from '../../lib/courseProgress';
import { COURSE_OUTLINE } from '../../lib/courseOutline';
import { stubSession } from '../../test/doubles/auth';
import { get } from '../../test/doubles/api';
import { CourseChapterView, CourseIndex } from './CourseView';
import { LessonView } from './LessonView';
import { ReviewView } from './ReviewView';

stubSession(() => ({ user: null }));

const FIRST = 'arithmetique-du-long-terme';
const SECOND = 'risque-horizon-allocation';
const lessons = (slug: string) => COURSE_OUTLINE.find((c) => c.slug === slug)!.lessons;

let progress: Progress;
let path = '';
function Probe() {
  progress = useProgress();
  path = useLocation().pathname;
  return null;
}

const renderAt = (at: string) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/apprendre" element={<CourseIndex />} />
          <Route path="/apprendre/revision" element={<ReviewView />} />
          <Route path="/apprendre/cours/:slug" element={<CourseChapterView />} />
          <Route path="/apprendre/cours/:slug/:lesson" element={<LessonView />} />
        </Routes>
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('reading the course', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  // The store is a module singleton shared with the files before this one.
  beforeEach(async () => {
    await act(() => resetCourseProgress());
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('resumes at the first lesson not gone through', () => {
    act(() => {
      for (const id of lessons(FIRST)) completeLesson(id);
      completeLesson(lessons(SECOND)[0]!);
    });
    renderAt('/apprendre');
    expect(screen.getByRole('link', { name: 'Reprendre' }).getAttribute('href')).toBe(
      `/apprendre/cours/${SECOND}/${lessons(SECOND)[1]}`,
    );
  });

  /** What `/recommendations` answers, by category and severity only: all the path reads. */
  const advise = (...cards: [category: string, severity: string][]) =>
    get.mockImplementation(async (at: string) =>
      at === '/recommendations'
        ? {
            score: 50,
            recommendations: cards.map(([category, severity]) => ({ category, severity })),
          }
        : undefined,
    );

  it('opens on the reserve when the advice warns about it, and says why', async () => {
    advise(['fees', 'info'], ['liquidity', 'warning']);
    renderAt('/apprendre');
    expect(
      await screen.findByText(/^Vos conseils signalent votre réserve de précaution\s: ces leçons/),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Commencer' }).getAttribute('href')).toBe(
      '/apprendre/cours/flux-reserve-et-discipline/reserve-de-precaution',
    );
    expect(screen.getByText('0 sur 9 lues')).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Trois filtres pour loger la réserve/ })).toBeTruthy();
  });

  it('follows the course in order when the advice raises nothing', async () => {
    advise(['liquidity', 'good']);
    renderAt('/apprendre');
    expect(await screen.findByText(/ne demande de commencer ailleurs/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Commencer' }).getAttribute('href')).toBe(
      `/apprendre/cours/${FIRST}/interets-composes`,
    );
  });

  it('fills in the year figures and lists, beside the lesson, the ones it cites', () => {
    renderAt('/apprendre/cours/flux-reserve-et-discipline/livrets-d-abord');
    // The prose runs through the glossary, which splits it into several elements.
    expect(screen.getByRole('article').textContent).toContain("Livret A jusqu'à 22 950 €");
    const margin = screen.getByRole('region', { name: 'Les chiffres de 2026 cités ici' });
    expect(
      within(margin)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual([
      'Prélèvement forfaitaire unique',
      "Ce qui reste d'un intérêt imposé, par euro",
      'Livret A, plafond de versements',
      'Livret de développement durable et solidaire, plafond',
      'Les deux livrets réunis, par personne',
    ]);
    expect(
      within(margin)
        .getAllByRole('definition')
        .map((d) => d.textContent),
    ).toEqual([
      '31,4\u202f%',
      '0,686',
      '22\u202f950\u202f€',
      '12\u202f000\u202f€',
      '34\u202f950\u202f€',
    ]);
  });

  it('starts at the first lesson when nothing is done yet', () => {
    renderAt('/apprendre');
    expect(screen.getByRole('link', { name: 'Commencer' }).getAttribute('href')).toBe(
      `/apprendre/cours/${FIRST}/interets-composes`,
    );
  });

  it("shows a chapter's progress as a progressbar, under a heading that is its title", () => {
    act(() => {
      for (const id of lessons(SECOND).slice(0, 3)) completeLesson(id);
    });
    renderAt(`/apprendre/cours/${SECOND}`);
    const bar = screen.getByRole('progressbar', {
      name: 'Risque, horizon et répartition du capital',
    });
    expect(bar.getAttribute('aria-valuenow')).toBe(
      String(Math.round((3 / lessons(SECOND).length) * 100)),
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Risque, horizon et répartition du capital',
    );
  });

  it('lands an old section link on the lesson that replaced it', () => {
    renderAt(`/apprendre/cours/${FIRST}#section-1`);
    expect(path).toBe(`/apprendre/cours/${FIRST}/rendement-reel`);
    cleanup();
    renderAt(`/apprendre/cours/${SECOND}#section-5`);
    expect(path).toBe(`/apprendre/cours/${SECOND}/capital-cible`);
  });

  it('sends a lesson rewritten away to the first lesson that replaced it', () => {
    renderAt(`/apprendre/cours/${SECOND}/consommer-le-capital`);
    expect(path).toBe(`/apprendre/cours/${SECOND}/capital-cible`);
  });

  it('marks a lesson done on Continue and opens the next one', () => {
    renderAt(`/apprendre/cours/${FIRST}/interets-composes`);
    fireEvent.click(screen.getByRole('button', { name: 'Continuer' }));
    expect(progress.done).toEqual(['interets-composes']);
    expect(path).toBe(`/apprendre/cours/${FIRST}/regle-des-72`);
  });

  // B3: opened by its address, the lesson leaves the first Tab to the sidebar.
  it('moves focus to the title on Continue, and not when the lesson is opened by its address', () => {
    renderAt(`/apprendre/cours/${FIRST}/interets-composes`);
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByRole('button', { name: 'Continuer' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('closes a chapter on its last lesson', () => {
    const last = lessons(FIRST).at(-1)!;
    renderAt(`/apprendre/cours/${FIRST}/${last}`);
    fireEvent.click(screen.getByRole('button', { name: 'Terminer le chapitre' }));
    expect(progress.done).toEqual([last]);
    expect(path).toBe(`/apprendre/cours/${FIRST}`);
  });

  it('announces the verdict, marks the right option, and sends a miss to review', () => {
    renderAt(`/apprendre/cours/${FIRST}/interets-composes`);
    const wrong = screen.getByRole('button', {
      name: 'On perd la première année, la moins rentable',
    });
    fireEvent.click(wrong);
    expect(screen.getByRole('status').textContent).toMatch(/^Non\..*reviendra en révision\.$/);
    expect(wrong.querySelector('svg')).toBeTruthy();
    expect(progress.reviews['interets-composes#0']).toEqual({ step: 0, due: expect.any(String) });

    const right = screen.getByRole('button', { name: 'On perd la dernière année, la plus forte' });
    expect(right.querySelector('svg')).toBeTruthy();
    fireEvent.click(right);
    expect(screen.getByRole('status').textContent).toMatch(/^Exact\./);
    expect(right.querySelector('svg')).toBeTruthy();
    expect(wrong.querySelector('svg')).toBeNull();
  });

  it('offers the review once a missed question is due, and walks it', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-02T09:00:00Z'));
    act(() => answerQuestion('regle-des-72#0', 0, false));
    renderAt('/apprendre');
    expect(screen.queryByRole('link', { name: 'Réviser' })).toBeNull();
    cleanup();

    vi.setSystemTime(new Date('2026-03-03T09:00:00Z'));
    renderAt('/apprendre');
    expect(screen.getByText("1 question manquée revient aujourd'hui.")).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Réviser' }));
    expect(path).toBe('/apprendre/revision');
    fireEvent.click(screen.getByRole('button', { name: 'En 18\u00a0ans environ' }));
    expect(screen.getByRole('status').textContent).toMatch(/reviendra dans 3\u00a0jours\.$/);
    expect(progress.reviews['regle-des-72#0']).toEqual({
      step: 1,
      due: '2026-03-06',
      seen: '2026-03-03',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Terminer' }));
    expect(screen.getByRole('status').textContent).toBe('Révision terminée.');
  });
});
