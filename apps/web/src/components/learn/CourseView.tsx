import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Card } from '../ui';
import {
  IconArrowLeft,
  IconArrowRight,
  IconChevronLeft,
  IconChevronRight,
  IconTick,
} from '../icons';
import {
  chaptersDone,
  completeLesson,
  dueReviews,
  lessonsDone,
  overallPercent,
  seedDemoProgress,
  useCourseSync,
  useProgress,
  type Progress,
} from '../../lib/courseProgress';
import { LEGACY_SECTIONS, RETIRED } from '../../lib/courseLegacy';
import { PATH_TRACKS, pathOrder, pathTracks } from '../../lib/coursePath';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { useUiLocale } from '../../lib/useUiLocale';
import {
  YEAR_FIGURES,
  citedFigures,
  yearFigureValues,
  type YearFigure,
} from '../../lib/yearFigures';
import { signalAchievement } from '../../lib/achievements';
import { useAuth } from '../../auth/AuthProvider';
import type { QuizQuestion } from './Question';
import './bundles';

interface CourseItem {
  /** Opening clause of the sentence, emphasized. Optional: some points read
   *  better as plain prose, and uniform bold leads look mechanical. */
  lead?: string;
  body: string;
}
export interface CourseLesson {
  /** Stable: progress is stored under it. See `lib/courseOutline.ts`. */
  id: string;
  title: string;
  items: CourseItem[];
  /** The one figure to keep, set apart from the prose. */
  figure?: { value: string; label: string };
  /** A kind of `examples.ts`. */
  example?: string;
  quiz?: QuizQuestion[];
}
export interface CourseChapter {
  slug: string;
  title: string;
  subtitle: string;
  lessons: CourseLesson[];
  takeaway: string;
}

/** The year's figures, for the `{{fig.key}}` the course text cites them by. */
export function useYearFigures() {
  const lang = useUiLocale();
  return useMemo(() => yearFigureValues(lang), [lang]);
}

/** The year's figures a lesson cites, read off its text and its example's before they are filled in. */
export function useCitedFigures(lessonId: string): YearFigure[] {
  const { i18n } = useTranslation('course');
  const lang = useUiLocale();
  return useMemo(() => {
    const raw = i18n.getResource(lang, 'course', '') as
      | {
          chapters: { lessons: { id: string; example?: string }[] }[];
          examples: Record<string, object>;
        }
      | undefined;
    const lesson = raw?.chapters.flatMap((c) => c.lessons).find((l) => l.id === lessonId);
    if (!lesson) return [];
    return citedFigures(JSON.stringify([lesson, lesson.example && raw?.examples[lesson.example]]));
  }, [i18n, lang, lessonId]);
}

/**
 * Figures of the year with what each one is, for the course home and a lesson's margin.
 * Folded on the home, where the whole table is reference most readers never open.
 */
export function YearFigures({
  keys,
  title,
  folded = false,
}: {
  keys: YearFigure[];
  title: string;
  folded?: boolean;
}) {
  const { t } = useTranslation('course');
  const fig = useYearFigures();
  const [open, setOpen] = useState(!folded);
  const id = useId();
  if (!keys.length) return null;
  const heading = 'font-mono text-xs tracking-wide text-ink-faint uppercase';
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-card border border-line p-5 max-sm:p-4"
    >
      {folded ? (
        <h2 className={heading}>
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls={id}
            className="flex w-full items-center gap-2 text-left uppercase hover:text-ink pointer-coarse:min-h-11"
          >
            <IconChevronRight
              width={14}
              height={14}
              aria-hidden
              className={clsx('shrink-0 transition-transform', open && 'rotate-90')}
            />
            {title}
            <span className="tnum ml-auto normal-case">
              {t('figures.count', { count: keys.length })}
            </span>
          </button>
        </h2>
      ) : (
        <h2 className={heading}>{title}</h2>
      )}
      {open && (
        <div id={id} className="flex flex-col gap-3">
          <dl className="grid gap-x-8 md:grid-cols-2">
            {keys.map((key) => (
              <div
                key={key}
                className="flex items-baseline justify-between gap-4 border-t border-line py-2"
              >
                <dt className="text-sm text-ink-soft">{t(`figures.list.${key}`, { fig })}</dt>
                <dd className="tnum shrink-0 text-sm font-medium text-ink">{fig[key]}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-ink-faint">{t('figures.note')}</p>
        </div>
      )}
    </section>
  );
}

/** Chapters come from the `course` locale namespace, so FR/EN stay in sync. */
export function useChapters(): CourseChapter[] {
  const { t } = useTranslation('course');
  const fig = useYearFigures();
  const list = t('chapters', { returnObjects: true, fig });
  return Array.isArray(list) ? (list as CourseChapter[]) : [];
}

const outlineOf = (chapters: CourseChapter[]) =>
  chapters.map((c) => ({ slug: c.slug, lessons: c.lessons.map((l) => l.id) }));

export const lessonHref = (slug: string, id: string) => `/apprendre/cours/${slug}/${id}`;

/** Reading at 200 words a minute, plus half a minute a question and one for the example. */
export function lessonMinutes(lesson: CourseLesson): number {
  const words = lesson.items.reduce(
    (n, it) => n + `${it.lead ?? ''} ${it.body}`.split(/\s+/).length,
    0,
  );
  return Math.ceil(words / 200 + (lesson.quiz?.length ?? 0) / 2 + (lesson.example ? 1 : 0));
}

/** A demo visitor starts mid-course rather than on an empty progress bar. */
function useDemoSeed(chapters: CourseChapter[]) {
  const { user } = useAuth();
  const isDemo = user?.isDemo ?? false;
  useEffect(() => {
    if (isDemo && chapters.length) seedDemoProgress(chapters);
  }, [isDemo, chapters]);
}

const NOTHING: Progress = { done: [], answers: {}, reviews: {} };

/**
 * Reports the course achievements `progress` earns and `before` had not. The course text
 * lives in this bundle and not in the API, so the browser is the only place that can tell
 * a finished chapter from a started one.
 */
function reportCourse(
  progress: Progress,
  chapters: CourseChapter[],
  { announce, before = NOTHING }: { announce: boolean; before?: Progress },
) {
  const outline = outlineOf(chapters);
  const now = chaptersDone(progress, outline);
  const was = chaptersDone(before, outline);
  const crossed = (at: number) => now >= at && was < at;
  if (progress.done.length >= 1 && before.done.length < 1) {
    signalAchievement('course_first_section', { announce });
  }
  if (crossed(1)) signalAchievement('course_chapter_1', { announce });
  if (crossed(4)) signalAchievement('course_chapters_4', { announce });
  if (crossed(chapters.length)) signalAchievement('course_done', { announce });
}

/**
 * Pulls the stored progress and records the course achievements it already holds (synced,
 * migrated, the demo's sample) without announcing them: only a gesture announces one.
 */
export function useCourse(chapters: CourseChapter[], progress: Progress) {
  useCourseSync();
  useDemoSeed(chapters);
  useEffect(() => {
    if (chapters.length) reportCourse(progress, chapters, { announce: false });
  }, [chapters, progress]);
}

/** Goes through a lesson, announcing the achievements this very gesture earns. */
export function finishLesson(id: string, progress: Progress, chapters: CourseChapter[]) {
  reportCourse(completeLesson(id), chapters, { announce: true, before: progress });
}

/** Thin progress bar, used for the whole course and for a single chapter. */
export function ProgressBar({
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

const PRIMARY =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-brand px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 pointer-coarse:min-h-11';

/** Lessons listed after the one to read now. */
const AHEAD = 4;

/**
 * The reader's way through the course: the lessons their advice is about first, then the
 * rest in order. Their situation is read off the same cards the advice page draws, so this
 * page never judges it a second time. While those cards are on the wire the course order
 * holds the place, unseen, so nothing moves when they land.
 */
function CoursePath({ chapters, progress }: { chapters: CourseChapter[]; progress: Progress }) {
  const { t } = useTranslation('course');
  const lang = useUiLocale();
  const { data, isPending, isError } = useQuery({
    queryKey: qk.recommendations(lang),
    queryFn: () =>
      api.get<{ recommendations: { category: string; severity: string }[] }>('/recommendations'),
  });
  const tracks = pathTracks(data?.recommendations ?? []);
  const done = new Set(progress.done);
  const lessons = new Map(
    chapters.flatMap((c, i) => c.lessons.map((l) => [l.id, { l, n: i + 1 }])),
  );
  const left = pathOrder(tracks, outlineOf(chapters)).filter((l) => !done.has(l.id));
  const [next, ...ahead] = left;
  const shown = next && lessons.get(next.id);
  if (!next || !shown) return null;

  const raised = new Set(tracks.flatMap((track) => PATH_TRACKS[track]));
  const raisedDone = [...raised].filter((id) => done.has(id)).length;
  const reason = next.track
    ? t(`path.reasons.${next.track}`)
    : tracks.length
      ? t('path.inOrder')
      : isError
        ? ''
        : t('path.noSignal');

  return (
    <Card
      className={clsx(
        'flex flex-col gap-4 transition-opacity duration-200',
        isPending && 'pointer-events-none opacity-0',
      )}
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-lg tracking-tight">{t('path.title')}</h2>
          {next.track && (
            <span className="tnum shrink-0 font-mono text-xs text-ink-faint">
              {t('path.count', { done: raisedDone, total: raised.size })}
            </span>
          )}
        </div>
        <p className="min-h-5 text-sm text-ink-soft">{isPending ? '' : reason}</p>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-[var(--radius-sm)] bg-surface-2 p-4 max-sm:flex-col max-sm:items-stretch">
        <div className="min-w-0">
          <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
            {t('chapterLabel', { n: shown.n })} · {t('minutes', { count: lessonMinutes(shown.l) })}
          </span>
          <p className="mt-0.5 font-display text-base tracking-tight text-ink">{shown.l.title}</p>
        </div>
        <Link to={lessonHref(next.slug, next.id)} className={PRIMARY}>
          {progress.done.length === 0 ? t('start') : t('resume')}
          <IconArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {ahead.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="font-mono text-xs tracking-wide text-ink-faint uppercase">
            {t('path.ahead')}
          </h3>
          <ol className="flex flex-col">
            {ahead.slice(0, AHEAD).map((l) => {
              const lesson = lessons.get(l.id)!.l;
              return (
                <li key={l.id} className="border-line not-first:border-t">
                  <Link
                    to={lessonHref(l.slug, l.id)}
                    className="-mx-2 flex items-center gap-4 rounded-[var(--radius-sm)] px-2 py-2.5 hover:bg-surface-2 pointer-coarse:min-h-11"
                  >
                    <span className="min-w-0 flex-1 text-sm text-ink">{lesson.title}</span>
                    <span className="shrink-0 text-xs text-ink-faint">
                      {t('minutes', { count: lessonMinutes(lesson) })}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Card>
  );
}

/** Table of contents: the reader's path, what to review today, then one card per chapter. */
export function CourseIndex() {
  const { t } = useTranslation('course');
  const chapters = useChapters();
  const progress = useProgress();
  const fig = useYearFigures();
  useCourse(chapters, progress);
  const outline = outlineOf(chapters);
  const pct = overallPercent(progress, outline);
  const due = dueReviews(progress).length;
  const ids = outline.flatMap((c) => c.lessons);
  const finished = ids.length > 0 && lessonsDone(progress, ids) === ids.length;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-ink-soft">{t('intro')}</p>

      <CoursePath chapters={chapters} progress={progress} />

      <Card className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
            {t('progressLabel')}
          </span>
          <span className="font-mono text-sm text-ink">{t('percent', { pct })}</span>
        </div>
        <ProgressBar pct={pct} label={t('progressLabel')} />
        <p className="text-xs text-ink-faint">
          {finished
            ? t('allDone')
            : t('progressDetail', { done: progress.done.length, total: ids.length })}
        </p>
        {due > 0 && (
          <div className="mt-2 flex items-center justify-between gap-4 border-t border-line pt-4 max-sm:flex-col max-sm:items-start">
            <div>
              <h2 className="font-display text-base tracking-tight">{t('reviewTitle')}</h2>
              <p className="mt-0.5 text-sm text-ink-soft">{t('reviewDetail', { count: due })}</p>
            </div>
            <Link to="/apprendre/revision" className={PRIMARY}>
              {t('reviewStart')}
              <IconArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-3 md:grid-cols-2">
        {chapters.map((c, i) => {
          const ids = c.lessons.map((l) => l.id);
          const done = lessonsDone(progress, ids);
          return (
            <Link
              key={c.slug}
              to={`/apprendre/cours/${c.slug}`}
              className="group rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <Card className="animate-rise flex h-full flex-col gap-2.5 transition-colors">
                <div className="flex items-center justify-between gap-2 font-mono text-xs tracking-wide text-ink-faint uppercase">
                  <span>{t('chapterLabel', { n: i + 1 })}</span>
                  {done === ids.length ? (
                    <span className="inline-flex items-center gap-1 text-brand">
                      <IconTick className="h-3.5 w-3.5" />
                      {t('chapterDone')}
                    </span>
                  ) : (
                    <span>{t('lessonsLabel', { count: ids.length })}</span>
                  )}
                </div>
                <h2 className="font-display text-base tracking-tight group-hover:text-brand">
                  {c.title}
                </h2>
                <p className="flex-1 text-sm text-ink-soft">{c.subtitle}</p>
                <ProgressBar
                  pct={Math.round((done / ids.length) * 100)}
                  label={c.title}
                  className="mt-1"
                />
              </Card>
            </Link>
          );
        })}
      </div>
      <YearFigures
        keys={Object.keys(YEAR_FIGURES) as YearFigure[]}
        title={t('figures.title', { fig })}
        folded
      />
      <p className="text-xs text-ink-faint">{t('note', { fig })}</p>
    </div>
  );
}

/**
 * Where an old `#section-k` link, bookmarked or shared before the course had lessons,
 * lands: the first lesson that took that section's place.
 */
function legacyLesson(slug: string, hash: string): string | undefined {
  const k = /^#section-(\d+)$/.exec(hash)?.[1];
  const id = k === undefined ? undefined : LEGACY_SECTIONS[slug]?.[Number(k)];
  return id && (RETIRED[id]?.lessons[0] ?? id);
}

export const backLink =
  'inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-line px-3 py-1.5 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11';

/** A chapter's contents: its lessons in order, each with its state and length. */
export function CourseChapterView() {
  const { t } = useTranslation('course');
  const { slug = '' } = useParams();
  const { hash, key } = useLocation();
  const chapters = useChapters();
  const progress = useProgress();
  useCourse(chapters, progress);
  const index = chapters.findIndex((c) => c.slug === slug);
  const chapter = chapters[index];
  // Reached from the last lesson's "Finish" too, whose button is gone with the lesson; not
  // when opened by its address, where the first Tab belongs to the sidebar.
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = Boolean(chapter);
  const opened = key === 'default';
  useEffect(() => {
    if (!opened) heading.current?.focus({ preventScroll: true });
  }, [slug, shown, opened]);

  const legacy = legacyLesson(slug, hash);
  if (chapter && legacy && chapter.lessons.some((l) => l.id === legacy)) {
    return <Navigate to={lessonHref(slug, legacy)} replace />;
  }

  if (!chapter) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <p className="text-sm text-ink-soft">{t('missing')}</p>
        <Link to="/apprendre" className="text-sm font-medium text-brand hover:underline">
          {t('back')}
        </Link>
      </Card>
    );
  }

  const prev = chapters[index - 1];
  const next = chapters[index + 1];
  const ids = chapter.lessons.map((l) => l.id);
  const done = lessonsDone(progress, ids);
  const first = chapter.lessons.find((l) => !progress.done.includes(l.id));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <Link to="/apprendre" className={clsx(backLink, 'self-start')}>
        <IconChevronLeft className="h-4 w-4" />
        {t('back')}
      </Link>

      <header className="flex flex-col gap-2">
        <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
          {t('chapterLabel', { n: index + 1 })} · {t('lessonsLabel', { count: ids.length })}
        </span>
        <h1
          ref={heading}
          tabIndex={-1}
          className="font-display text-3xl tracking-tight outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {chapter.title}
        </h1>
        <p className="text-sm text-ink-soft">{chapter.subtitle}</p>
        <div className="mt-2 flex items-center gap-3">
          <ProgressBar
            pct={Math.round((done / ids.length) * 100)}
            label={chapter.title}
            className="flex-1"
          />
          <span className="tnum shrink-0 font-mono text-xs text-ink-soft">
            {done}/{ids.length}
          </span>
        </div>
        {first && (
          <Link to={lessonHref(slug, first.id)} className={clsx(PRIMARY, 'mt-2 self-start')}>
            {done === 0 ? t('start') : t('resume')}
            <IconArrowRight className="h-4 w-4" />
          </Link>
        )}
      </header>

      <Card className="p-0">
        <ol className="flex flex-col">
          {chapter.lessons.map((lesson, li) => {
            const isDone = progress.done.includes(lesson.id);
            return (
              <li key={lesson.id} className="border-line not-first:border-t">
                <Link
                  to={lessonHref(slug, lesson.id)}
                  className="flex items-center gap-4 px-5 py-3.5 hover:bg-surface-2 max-sm:px-4"
                >
                  <span className="tnum w-6 shrink-0 text-right font-mono text-xs text-ink-faint">
                    {li + 1}
                  </span>
                  <span className="min-w-0 flex-1 text-sm text-ink">{lesson.title}</span>
                  <span className="shrink-0 text-xs text-ink-faint">
                    {t('minutes', { count: lessonMinutes(lesson) })}
                  </span>
                  <span className="flex w-4 shrink-0 justify-center">
                    {isDone && (
                      <IconTick
                        className="h-4 w-4 text-brand"
                        role="img"
                        aria-label={t('lessonDone')}
                      />
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </Card>

      <Card className="flex flex-col gap-1.5">
        <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
          {t('takeawayLabel')}
        </span>
        <p className="text-[1.0625rem] leading-[1.75] text-ink">{chapter.takeaway}</p>
      </Card>

      <nav
        aria-label={t('chapterNav')}
        className="flex items-stretch justify-between gap-3 max-sm:flex-col"
      >
        {prev ? (
          <Link
            to={`/apprendre/cours/${prev.slug}`}
            className="flex flex-1 items-center gap-3 rounded-[var(--radius-sm)] border border-line px-4 py-3 text-sm hover:bg-surface-2"
          >
            <IconArrowLeft className="h-4 w-4 shrink-0 text-ink-faint" />
            <span>
              <span className="block text-xs text-ink-faint">{t('prevChapter')}</span>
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
              <span className="block text-xs text-ink-faint">{t('nextChapter')}</span>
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
