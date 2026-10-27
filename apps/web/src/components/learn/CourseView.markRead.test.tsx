import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import i18n from '../../i18n';
import { isSectionRead, setChapterRead, setQuizPick, useProgress } from '../../lib/courseProgress';
import { stubSession } from '../../test/doubles/auth';
import { CourseChapterView } from './CourseView';

stubSession(() => ({ user: null }));

const SLUG = 'arithmetique-du-long-terme';
let read = (_si: number) => false;
function Probe() {
  const { read: state } = useProgress();
  read = (si) => isSectionRead(state, SLUG, si);
  return null;
}

const renderChapter = () =>
  render(
    <MemoryRouter initialEntries={[`/apprendre/cours/${SLUG}`]}>
      <Routes>
        <Route path="/apprendre/cours/:slug" element={<CourseChapterView />} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  );

describe('marking a section read without the quiz', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  // The store is a module singleton the shared registry hands over from the previous file,
  // which may have left this chapter read: start from an unread one, and leave one behind.
  const unread = () => {
    setChapterRead(SLUG, 6, false);
    for (let si = 0; si < 6; si++) for (let q = 0; q < 2; q++) setQuizPick(SLUG, si, q, null);
  };
  beforeEach(unread);
  afterEach(() => {
    cleanup();
    unread();
  });

  const sectionButton = () => screen.getAllByRole('button', { name: 'Marquer comme lu' })[0]!;

  it('asks first, and cancelling leaves the section unread', () => {
    renderChapter();
    fireEvent.click(sectionButton());
    const dialog = screen.getByRole('dialog', { name: 'Sûr de vous\u202f?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revenir aux questions' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(read(0)).toBe(false);
  });

  it('marks it once confirmed', () => {
    renderChapter();
    fireEvent.click(sectionButton());
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Marquer comme lu' }));
    expect(read(0)).toBe(true);
  });

  it('does not ask once the quiz is right', () => {
    act(() => {
      setQuizPick(SLUG, 0, 0, 1);
      setQuizPick(SLUG, 0, 1, 0);
    });
    renderChapter();
    // Solving ticked it; unticking and ticking again needs no confirmation.
    fireEvent.click(screen.getAllByRole('button', { name: 'Lu' })[0]!);
    fireEvent.click(sectionButton());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(read(0)).toBe(true);
  });

  it('asks before marking the whole chapter, and Escape cancels', () => {
    renderChapter();
    fireEvent.click(screen.getByRole('button', { name: 'Marquer tout le chapitre comme lu' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(read(0)).toBe(false);
  });
});
