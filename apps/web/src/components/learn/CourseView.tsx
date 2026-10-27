import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card } from '../ui';
import { ConfirmDialog } from '../goals/ConfirmDialog';
import { IconArrowLeft, IconArrowRight, IconCheck, IconChevronLeft, IconClose } from '../icons';
import {
  chaptersDone,
  isSectionRead,
  markSectionRead,
  nextUnread,
  overallPercent,
  readCount,
  sectionPicks,
  seedDemoProgress,
  setChapterRead,
  setQuizPick,
  toggleSectionRead,
  useCourseSync,
  useProgress,
  type ReadState,
} from '../../lib/courseProgress';
import { signalAchievement } from '../../lib/achievements';
import { useAuth } from '../../auth/AuthProvider';
import { GlossaryText, planBlock, useGlossaryMatcher } from './GlossaryText';
import { courseBridge } from './bridges';
import { courseCrossRefs, sectionAnchorId } from './crossRefs';
import { CrossRefs } from './CrossRefs';
import { ToolBridge } from './ToolBridge';
import './bundles';

interface CourseItem {
  /** Opening clause of the sentence, emphasized. Optional: some points read
   *  better as plain prose, and uniform bold leads look mechanical. */
  lead?: string;
  body: string;
}
interface QuizQuestion {
  question: string;
  options: string[];
  answer: number;
  why: string;
}
interface CourseSection {
  title: string;
  items: CourseItem[];
  quiz?: QuizQuestion[];
}
export interface CourseChapter {
  slug: string;
  emoji: string;
  title: string;
  subtitle: string;
  sections: CourseSection[];
  takeaway: string;
}

/** Chapters come from the `course` locale namespace, so FR/EN stay in sync. */
function useChapters(): CourseChapter[] {
  const { t } = useTranslation('course');
  const list = t('chapters', { returnObjects: true });
  return Array.isArray(list) ? (list as CourseChapter[]) : [];
}

const countItems = (c: CourseChapter) => c.sections.reduce((n, s) => n + s.items.length, 0);

/** A demo visitor starts mid-course rather than on an empty progress bar. */
function useDemoSeed(chapters: CourseChapter[]) {
  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;
  useEffect(() => {
    if (isDemo && chapters.length) seedDemoProgress(chapters);
  }, [isDemo, chapters]);
}

/**
 * Reports the course achievements. The course text and its section counts live in
 * this bundle and not in the API, so the browser is the only place that can tell a
 * finished chapter from a started one.
 */
function useCourseSignals(chapters: CourseChapter[], read: ReadState) {
  useCourseSync();
  useEffect(() => {
    if (!chapters.length) return;
    const totals = chapters.map((c) => ({ slug: c.slug, total: c.sections.length }));
    const sectionsRead = totals.reduce((n, c) => n + readCount(read, c.slug, c.total), 0);
    const done = chaptersDone(read, totals);

    if (sectionsRead >= 1) signalAchievement('course_first_section');
    if (done >= 1) signalAchievement('course_chapter_1');
    if (done >= 4) signalAchievement('course_chapters_4');
    if (done >= chapters.length) signalAchievement('course_done');
  }, [chapters, read]);
}

/** Thin progress bar, used for the whole course and for a single chapter. */
function ProgressBar({
  pct,
  label,
  className,
}: {
  pct: number;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={clsx('h-1.5 overflow-hidden rounded-full bg-surface-2', className)}
    >
      <div
        className="h-full rounded-full bg-brand transition-[width] duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Table of contents: one card per chapter with its own reading progress. */
export function CourseIndex() {
  const { t } = useTranslation('course');
  const chapters = useChapters();
  const { read } = useProgress();
  useDemoSeed(chapters);
  useCourseSignals(chapters, read);
  const totals = chapters.map((c) => ({ slug: c.slug, total: c.sections.length }));
  const pct = overallPercent(read, totals);
  const next = nextUnread(read, totals);
  const nextChapter = next ? chapters.find((c) => c.slug === next.slug) : undefined;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-6 max-md:flex-col max-md:items-start">
        <p className="text-sm text-ink-soft">{t('intro')}</p>
        {nextChapter ? (
          <Link
            to={`/apprendre/cours/${nextChapter.slug}${next!.index ? `#${sectionAnchorId(next!.index)}` : ''}`}
            className="inline-flex shrink-0 items-center gap-2 rounded-[var(--radius-sm)] bg-brand px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 pointer-coarse:min-h-9"
          >
            {pct === 0 ? t('start') : t('resume')}
            <IconArrowRight className="h-4 w-4" />
          </Link>
        ) : null}
      </div>

      <Card className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
            {t('progressLabel')}
          </span>
          <span className="font-mono text-sm text-ink">{t('percent', { pct })}</span>
        </div>
        <ProgressBar pct={pct} label={t('progressLabel')} />
        <p className="text-xs text-ink-faint">
          {next
            ? t('progressDetail', {
                done: totals.reduce((n, c) => n + readCount(read, c.slug, c.total), 0),
                total: totals.reduce((n, c) => n + c.total, 0),
              })
            : t('allDone')}
        </p>
      </Card>

      <div className="grid gap-4 xl:grid-cols-3 md:grid-cols-2">
        {chapters.map((c, i) => {
          const done = readCount(read, c.slug, c.sections.length);
          const chapterPct = Math.round((done / c.sections.length) * 100);
          return (
            <Link
              key={c.slug}
              to={`/apprendre/cours/${c.slug}`}
              className="group rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <Card className="animate-rise flex h-full flex-col gap-2.5 transition-colors">
                <div className="flex items-center justify-between gap-2 font-mono text-xs tracking-wide text-ink-faint uppercase">
                  <span>{t('chapterLabel', { n: i + 1 })}</span>
                  {done === c.sections.length ? (
                    <span className="inline-flex items-center gap-1 text-brand">
                      <IconCheck className="h-3.5 w-3.5" />
                      {t('doneBadge')}
                    </span>
                  ) : (
                    <span>{t('pointsLabel', { count: countItems(c) })}</span>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  <span aria-hidden className="text-xl leading-none">
                    {c.emoji}
                  </span>
                  <h2 className="font-display text-base tracking-tight group-hover:text-brand">
                    {c.title}
                  </h2>
                </div>
                <p className="flex-1 text-sm text-ink-soft">{c.subtitle}</p>
                <ProgressBar pct={chapterPct} label={c.title} className="mt-1" />
              </Card>
            </Link>
          );
        })}
      </div>
      <p className="text-xs text-ink-faint">{t('note')}</p>
    </div>
  );
}

/** One multiple-choice question: pick an option, then see the answer explained.
 *  The pick lives in the section rail, which watches for a full set of right
 *  answers. */
function Question({
  q,
  n,
  picked,
  onPick,
}: {
  q: QuizQuestion;
  n: number;
  picked: number | null;
  onPick: (value: number | null) => void;
}) {
  const { t } = useTranslation('course');
  const answered = picked !== null;
  return (
    // Tagged so an end-to-end test can walk one question's options.
    <div data-quiz-question className="flex flex-col gap-2">
      <p className="text-sm font-medium text-ink">
        <span className="mr-1.5 font-mono text-xs text-ink-faint">{n}.</span>
        {q.question}
      </p>
      <div className="flex flex-col gap-1.5">
        {q.options.map((opt, i) => {
          const right = i === q.answer;
          const chosen = picked === i;
          return (
            // Answering stays open: clicking another option simply changes the
            // pick. This is a self-check, not an exam.
            <button
              key={opt}
              type="button"
              aria-pressed={chosen}
              onClick={() => onPick(chosen ? null : i)}
              className={clsx(
                'rounded-[var(--radius-sm)] border px-3 py-2 text-left text-sm transition-colors',
                !answered && 'border-line text-ink-soft hover:bg-surface-2',
                answered && right && 'bg-positive/10 text-ink',
                answered && !right && chosen && 'bg-negative/10 text-ink',
                answered && !right && !chosen && 'border-line text-ink-faint hover:text-ink-soft',
              )}
            >
              <span className="flex items-start justify-between gap-2">
                {opt}
                {chosen ? (
                  right ? (
                    <IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-positive" />
                  ) : (
                    <IconClose className="mt-0.5 h-4 w-4 shrink-0 text-negative" />
                  )
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <div role="status">
        {answered ? (
          <p className="text-xs leading-relaxed text-ink-soft">
            <span
              className={clsx(
                'font-medium',
                picked === q.answer ? 'text-positive' : 'text-negative',
              )}
            >
              {picked === q.answer ? t('quizRight') : t('quizWrong')}
            </span>{' '}
            {q.why}
          </p>
        ) : (
          <p className="text-xs text-ink-faint">{t('quizHint')}</p>
        )}
      </div>
    </div>
  );
}

const quizSolved = (quiz: QuizQuestion[], picks: (number | null)[]) =>
  quiz.every((q, i) => picks[i] === q.answer);

/** Right-hand rail of a section: check your understanding, then tick it off. */
function SectionAside({
  quiz,
  read,
  picks,
  onPick,
  onToggle,
  onSolved,
}: {
  quiz?: QuizQuestion[];
  read: boolean;
  picks: (number | null)[];
  onPick: (question: number, value: number | null) => void;
  onToggle: () => void;
  /** Fired once every question of the section is answered correctly. */
  onSolved: () => void;
}) {
  const { t } = useTranslation('course');
  const solved = quiz?.length ? quizSolved(quiz, picks) : false;
  // Getting the whole quiz right ticks the section off: answering is the proof
  // of reading. Only ever adds the tick, so a later wrong pick does not undo it.
  const solvedRef = useRef(false);
  useEffect(() => {
    if (solved && !solvedRef.current) {
      solvedRef.current = true;
      onSolved();
    }
  }, [solved, onSolved]);

  return (
    /* Named so it is distinguishable from the layout's sidebar: a chapter page carries
       two `aside` landmarks, and axe's landmark-unique asks same-role landmarks for
       different accessible names. Naming one of the two settles it, and this is the
       specific one. The label is never displayed. */
    <aside
      aria-label={t('sidePanelLabel')}
      className="flex flex-col gap-4 xl:border-l xl:border-line xl:pl-6 max-xl:border-t max-xl:border-line max-xl:pt-5"
    >
      {quiz?.length ? (
        <div className="flex flex-col gap-4">
          <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
            {t('quizTitle')}
          </span>
          {quiz.map((q, i) => (
            <Question
              key={q.question}
              q={q}
              n={i + 1}
              picked={picks[i] ?? null}
              onPick={(v) => onPick(i, v)}
            />
          ))}
        </div>
      ) : null}
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={read}
        className={clsx(
          'inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] border px-3 py-2 text-sm font-medium transition-colors',
          read
            ? 'bg-brand-soft text-brand'
            : 'border-line text-ink-soft hover:bg-surface-2 hover:text-ink',
        )}
      >
        <IconCheck className="h-4 w-4" />
        {read ? t('markedRead') : t('markRead')}
      </button>
    </aside>
  );
}

/** The reader for one chapter: numbered teaching points, quiz, prev/next. */
export function CourseChapterView() {
  const { t } = useTranslation('course');
  const { slug } = useParams();
  const { hash } = useLocation();
  const chapters = useChapters();
  const { read: readState, quiz: quizState } = useProgress();
  useDemoSeed(chapters);
  useCourseSignals(chapters, readState);
  const glossary = useGlossaryMatcher();
  // Ticking off a section whose quiz was not got right skips the check, so it is asked first.
  const [skip, setSkip] = useState<{ chapter: boolean; run: () => void } | null>(null);
  const index = chapters.findIndex((c) => c.slug === slug);
  const chapterAt = index < 0 ? undefined : chapters[index];
  // Each section decides its own glossary links: lead and body of every point,
  // flattened in reading order, so a term is underlined once per section.
  const plans = useMemo(
    () =>
      (chapterAt?.sections ?? []).map((s) =>
        planBlock(
          s.items.flatMap((it) => [it.lead ?? '', it.body]),
          glossary,
        ),
      ),
    [chapterAt, glossary],
  );

  // A chapter has seven sections, so a cross reference that only named the chapter would
  // drop the reader at the top and leave them to find the passage. The fragment is
  // resolved after the text arrives, which is why the chapter is a dependency: the course
  // bundle for the current language is registered lazily, so on a cold load the section
  // does not exist yet when the hash is first read.
  useEffect(() => {
    if (!hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash, chapterAt]);

  if (index < 0) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <p className="text-sm text-ink-soft">{t('missing')}</p>
        <Link to="/apprendre" className="text-sm font-medium text-brand hover:underline">
          {t('back')}
        </Link>
      </Card>
    );
  }

  const chapter = chapters[index]!;
  const prev = chapters[index - 1];
  const next = chapters[index + 1];
  const total = chapter.sections.length;
  const done = readCount(readState, chapter.slug, total);
  const pct = Math.round((done / total) * 100);
  let n = 0;
  const unproven = (si: number) => {
    const quiz = chapter.sections[si]?.quiz;
    return Boolean(quiz?.length) && !quizSolved(quiz!, sectionPicks(quizState, chapter.slug, si));
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Compact bar replacing the page title and the tab strip while reading:
          one level of chrome instead of three. */}
      {/* 63px: the mobile app header's height (AppLayout), which this bar must sit under. */}
      <div className="sticky top-0 z-20 -mx-6 max-md:top-[63px] border-b border-line bg-paper/95 px-6 py-3 backdrop-blur max-md:-mx-4 max-md:px-4">
        <div className="flex items-center gap-4">
          <Link
            to="/apprendre"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-line px-3 py-1.5 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9"
          >
            <IconChevronLeft className="h-4 w-4" />
            {t('back')}
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate font-mono max-sm:hidden text-xs tracking-wide text-ink-faint uppercase">
                {t('chapterLabel', { n: index + 1 })} · {chapter.title}
              </span>
              <span className="shrink-0 font-mono text-xs text-ink-soft">
                {t('sectionsDone', { done, total })}
              </span>
            </div>
            <ProgressBar pct={pct} label={chapter.title} className="mt-1.5" />
          </div>
          <div className="flex shrink-0 gap-1.5">
            {prev ? (
              <Link
                to={`/apprendre/cours/${prev.slug}`}
                aria-label={t('prev')}
                title={prev.title}
                className="inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-line p-2 text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
              >
                <IconArrowLeft className="h-4 w-4" />
              </Link>
            ) : null}
            {next ? (
              <Link
                to={`/apprendre/cours/${next.slug}`}
                aria-label={t('next')}
                title={next.title}
                className="inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-line p-2 text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
              >
                <IconArrowRight className="h-4 w-4" />
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      <header className="flex flex-col gap-1.5">
        <h1 className="flex items-center gap-3 font-display text-3xl tracking-tight">
          <span aria-hidden className="text-3xl leading-none">
            {chapter.emoji}
          </span>
          {chapter.title}
        </h1>
        <p className="text-sm text-ink-soft">{chapter.subtitle}</p>
      </header>

      <div className="flex flex-col gap-4">
        {chapter.sections.map((s, si) => {
          const sectionRead = isSectionRead(readState, chapter.slug, si);
          const plan = plans[si] ?? [];
          return (
            <Card
              key={s.title}
              id={sectionAnchorId(si)}
              className={clsx(
                'animate-rise transition-colors',
                // Room above the anchored card so a section scrolled to does not sit
                // flush under the sticky chapter bar.
                'scroll-mt-24 max-md:scroll-mt-36',
                sectionRead && 'bg-brand/[0.03]',
              )}
            >
              {/* Wide reading column, with the quiz taking the room the text
                  does not need rather than leaving a gutter. */}
              <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_minmax(300px,26rem)]">
                <div className="flex flex-col gap-4">
                  <h2 className="font-display text-xl tracking-tight text-brand">{s.title}</h2>
                  <ol className="flex flex-col gap-5">
                    {s.items.map((it, ii) => {
                      n += 1;
                      return (
                        <li key={it.body} className="flex gap-4">
                          <span className="mt-1.5 w-6 shrink-0 text-right font-mono text-xs text-ink-faint">
                            {String(n).padStart(2, '0')}
                          </span>
                          <p className="text-[1.0625rem] leading-[1.75] text-ink-soft">
                            {it.lead ? (
                              <span className="font-medium text-ink">
                                <GlossaryText text={it.lead} hits={plan[ii * 2]} />{' '}
                              </span>
                            ) : null}
                            <GlossaryText text={it.body} hits={plan[ii * 2 + 1]} />
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                  <CrossRefs refs={courseCrossRefs(chapter.slug, si)} className="mt-1" />
                  <ToolBridge bridge={courseBridge(chapter.slug, si)} className="mt-1" />
                </div>
                <SectionAside
                  quiz={s.quiz}
                  read={sectionRead}
                  picks={sectionPicks(quizState, chapter.slug, si)}
                  onPick={(qi, value) => setQuizPick(chapter.slug, si, qi, value)}
                  onToggle={() => {
                    const run = () => toggleSectionRead(chapter.slug, si);
                    if (!sectionRead && unproven(si)) setSkip({ chapter: false, run });
                    else run();
                  }}
                  onSolved={() => markSectionRead(chapter.slug, si)}
                />
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="flex flex-col gap-1.5">
        <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
          {t('takeawayLabel')}
        </span>
        <p className="text-[1.0625rem] leading-[1.75] text-ink">{chapter.takeaway}</p>
      </Card>

      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => {
            const run = () => setChapterRead(chapter.slug, total, done < total);
            const asks =
              done < total &&
              chapter.sections.some(
                (_, si) => !isSectionRead(readState, chapter.slug, si) && unproven(si),
              );
            if (asks) setSkip({ chapter: true, run });
            else run();
          }}
          className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border px-4 py-2.5 text-sm font-medium text-ink hover:bg-surface-2"
        >
          <IconCheck className="h-4 w-4" />
          {done < total ? t('markChapterRead') : t('markChapterUnread')}
        </button>
      </div>

      {skip && (
        <ConfirmDialog
          title={t('skipTitle')}
          body={t(skip.chapter ? 'skipChapterBody' : 'skipSectionBody')}
          confirmLabel={t(skip.chapter ? 'markChapterRead' : 'markRead')}
          cancelLabel={t('skipCancel')}
          busy={false}
          danger={false}
          onCancel={() => setSkip(null)}
          onConfirm={() => {
            setSkip(null);
            skip.run();
          }}
        />
      )}

      <nav className="flex items-stretch justify-between gap-3 max-sm:flex-col">
        {prev ? (
          <Link
            to={`/apprendre/cours/${prev.slug}`}
            className="flex flex-1 items-center gap-3 rounded-[var(--radius-sm)] border border-line px-4 py-3 text-sm hover:bg-surface-2"
          >
            <IconArrowLeft className="h-4 w-4 shrink-0 text-ink-faint" />
            <span>
              <span className="block text-xs text-ink-faint">{t('prev')}</span>
              <span className="text-ink">{prev.title}</span>
            </span>
          </Link>
        ) : (
          <span className="flex-1" />
        )}
        {next ? (
          <Link
            to={`/apprendre/cours/${next.slug}`}
            className="flex flex-1 items-center justify-end gap-3 rounded-[var(--radius-sm)] border border-line px-4 py-3 text-right text-sm hover:bg-surface-2"
          >
            <span>
              <span className="block text-xs text-ink-faint">{t('next')}</span>
              <span className="text-ink">{next.title}</span>
            </span>
            <IconArrowRight className="h-4 w-4 shrink-0 text-ink-faint" />
          </Link>
        ) : (
          <span className="flex-1" />
        )}
      </nav>
    </div>
  );
}
