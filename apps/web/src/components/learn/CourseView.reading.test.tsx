import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import i18n from '../../i18n';
import { markSectionRead, setChapterRead, setQuizPick } from '../../lib/courseProgress';
import { stubSession } from '../../test/doubles/auth';
import { CourseChapterView, CourseIndex } from './CourseView';

stubSession(() => ({ user: null }));

const FIRST = 'arithmetique-du-long-terme';
const SECOND = 'risque-horizon-allocation';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/apprendre" element={<CourseIndex />} />
        <Route path="/apprendre/cours/:slug" element={<CourseChapterView />} />
      </Routes>
    </MemoryRouter>,
  );

describe('reading the course', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(() => {
    cleanup();
    setChapterRead(FIRST, 6, false);
    setChapterRead(SECOND, 6, false);
    setQuizPick(FIRST, 0, 0, null);
  });

  it('resumes at the first unread section, not at the top of its chapter', () => {
    setChapterRead(FIRST, 6, true);
    markSectionRead(SECOND, 0);
    markSectionRead(SECOND, 1);
    renderAt('/apprendre');
    expect(screen.getByRole('link', { name: 'Reprendre' }).getAttribute('href')).toBe(
      `/apprendre/cours/${SECOND}#section-2`,
    );
  });

  it('starts a chapter at its title when nothing in it is read yet', () => {
    renderAt('/apprendre');
    expect(screen.getByRole('link', { name: 'Commencer' }).getAttribute('href')).toBe(
      `/apprendre/cours/${FIRST}`,
    );
  });

  it('exposes progress as a progressbar with its value', () => {
    markSectionRead(FIRST, 0);
    markSectionRead(FIRST, 1);
    markSectionRead(FIRST, 2);
    renderAt(`/apprendre/cours/${FIRST}`);
    const bar = screen.getByRole('progressbar', { name: "L'arithmétique du long terme" });
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
  });

  it('keeps the chapter emoji out of its heading name', () => {
    renderAt(`/apprendre/cours/${FIRST}`);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('📈');
    expect(
      screen.getByRole('heading', { level: 1, name: "L'arithmétique du long terme" }),
    ).toBeTruthy();
  });

  it('announces the verdict and marks the chosen option', () => {
    renderAt(`/apprendre/cours/${FIRST}`);
    const wrong = screen.getByRole('button', {
      name: 'Il manque la première année, la moins rentable',
    });
    fireEvent.click(wrong);
    expect(screen.getAllByRole('status')[0]!.textContent).toMatch(/^Non\./);
    expect(wrong.querySelector('svg')).toBeTruthy();
    const right = screen.getByRole('button', {
      name: 'Il manque la dernière année, la plus productive',
    });
    fireEvent.click(right);
    expect(screen.getAllByRole('status')[0]!.textContent).toMatch(/^Exact\./);
    expect(right.querySelector('svg')).toBeTruthy();
    expect(wrong.querySelector('svg')).toBeNull();
  });
});
