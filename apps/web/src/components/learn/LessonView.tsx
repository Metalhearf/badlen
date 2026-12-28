import { useEffect, useMemo, useRef } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card } from '../ui';
import { IconArrowLeft, IconArrowRight, IconChevronLeft } from '../icons';
import { answerQuestion, useProgress } from '../../lib/courseProgress';
import { questionId, RETIRED } from '../../lib/courseLegacy';
import { GlossaryText, planBlock, useGlossaryMatcher } from './GlossaryText';
import { courseBridge } from './bridges';
import { courseCrossRefs } from './crossRefs';
import { CrossRefs } from './CrossRefs';
import { ToolBridge } from './ToolBridge';
import { LessonExample } from './LessonExample';
import { Question } from './Question';
import {
  backLink,
  finishLesson,
  lessonHref,
  lessonMinutes,
  ProgressBar,
  useChapters,
  useCitedFigures,
  useCourse,
  useYearFigures,
  YearFigures,
} from './CourseView';

const arrow =
  'inline-flex items-center justify-center rounded-[var(--radius-sm)] border border-line p-2 text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11';

/** One lesson: an idea, its figure, an example to move, a question, then on to the next. */
export function LessonView() {
  const { t } = useTranslation('course');
  const { slug = '', lesson: lessonId = '' } = useParams();
  const navigate = useNavigate();
  const chapters = useChapters();
  const progress = useProgress();
  useCourse(chapters, progress);
  const glossary = useGlossaryMatcher();
  const fig = useYearFigures();
  const cited = useCitedFigures(lessonId);
  const ci = chapters.findIndex((c) => c.slug === slug);
  const chapter = chapters[ci];
  const li = chapter?.lessons.findIndex((l) => l.id === lessonId) ?? -1;
  const lesson = chapter?.lessons[li];
  const heading = useRef<HTMLHeadingElement>(null);
  // The window keeps its place across routes; a lesson starts at its top, and so does the
  // keyboard, or "Continue" leaves focus on the previous lesson's button, read as nothing.
  // Opened by its address, the page keeps the browser's start, where the first Tab is the sidebar.
  const shown = Boolean(lesson);
  const opened = useLocation().key === 'default';
  useEffect(() => {
    document.scrollingElement?.scrollTo?.(0, 0);
    if (!opened) heading.current?.focus({ preventScroll: true });
  }, [lessonId, shown, opened]);
  // A term is underlined once per lesson: lead and body of every point, in reading order.
  const plan = useMemo(
    () =>
      planBlock(
        (lesson?.items ?? []).flatMap((it) => [it.lead ?? '', it.body]),
        glossary,
      ),
    [lesson, glossary],
  );

  // A lesson rewritten away keeps its address: it lands on the first that replaced it.
  const successor = lesson ? undefined : RETIRED[lessonId]?.lessons[0];
  if (chapter && successor) return <Navigate to={lessonHref(slug, successor)} replace />;

  if (!chapter || !lesson) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <p className="text-sm text-ink-soft">{t('lessonMissing')}</p>
        <Link
          to={chapter ? `/apprendre/cours/${slug}` : '/apprendre'}
          className="text-sm font-medium text-brand hover:underline"
        >
          {chapter ? chapter.title : t('back')}
        </Link>
      </Card>
    );
  }

  const total = chapter.lessons.length;
  const prev = chapter.lessons[li - 1];
  const next = chapter.lessons[li + 1];
  const contents = `/apprendre/cours/${slug}`;

  return (
    <div className="flex flex-col gap-6">
      {/* One compact bar instead of the page title and the tab strip while reading. 63px:
          the mobile app header's height (AppLayout), which this bar must sit under; from `md`
          that header is a fixed 56px (top-14). */}
      <div className="sticky top-14 z-20 -mx-6 border-b border-line bg-paper/95 px-6 py-3 backdrop-blur max-md:top-[63px] max-md:-mx-4 max-md:px-4">
        <div className="mx-auto flex max-w-3xl items-center gap-4">
          <Link to={contents} className={backLink}>
            <IconChevronLeft className="h-4 w-4" />
            {t('toChapter')}
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate font-medium text-xs tracking-wider text-ink-faint uppercase max-sm:hidden">
                {t('chapterLabel', { n: ci + 1 })} · {chapter.title}
              </span>
              <span className="tnum shrink-0 text-xs text-ink-soft">
                {t('lessonOf', { n: li + 1, total })}
              </span>
            </div>
            <ProgressBar
              pct={Math.round(((li + 1) / total) * 100)}
              label={t('lessonOf', { n: li + 1, total })}
              className="mt-1.5"
            />
          </div>
          <div className="flex shrink-0 gap-1.5">
            {prev && (
              <Link
                to={lessonHref(slug, prev.id)}
                aria-label={t('prev')}
                title={prev.title}
                className={arrow}
              >
                <IconArrowLeft className="h-4 w-4" />
              </Link>
            )}
            {next && (
              <Link
                to={lessonHref(slug, next.id)}
                onClick={() => finishLesson(lesson.id, progress, chapters)}
                aria-label={t('next')}
                title={next.title}
                className={arrow}
              >
                <IconArrowRight className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </div>

      <article className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-1.5">
          <span className="font-medium text-xs tracking-wider text-ink-faint uppercase">
            {t('minutes', { count: lessonMinutes(lesson) })}
          </span>
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-display text-3xl tracking-tight outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {lesson.title}
          </h1>
        </header>

        <div className="flex flex-col gap-4">
          {lesson.items.map((it, ii) => (
            <p key={it.body} className="text-[1.0625rem] leading-[1.75] text-ink-soft">
              {it.lead ? (
                <span className="font-medium text-ink">
                  <GlossaryText text={it.lead} hits={plan[ii * 2]} />{' '}
                </span>
              ) : null}
              <GlossaryText text={it.body} hits={plan[ii * 2 + 1]} />
            </p>
          ))}
        </div>

        {lesson.figure && (
          <figure className="flex flex-col gap-1 rounded-card bg-brand-soft px-5 py-4">
            <span className="font-medium text-xs tracking-wider text-brand uppercase">
              {t('figureLabel')}
            </span>
            <span className="tnum font-display text-3xl tracking-tight text-ink">
              {lesson.figure.value}
            </span>
            <figcaption className="text-sm text-ink-soft">{lesson.figure.label}</figcaption>
          </figure>
        )}

        {lesson.example && <LessonExample key={lesson.id} kind={lesson.example} />}
        <YearFigures keys={cited} title={t('figures.cited', { fig })} />

        <CrossRefs refs={courseCrossRefs(lesson.id)} />
        <ToolBridge bridge={courseBridge(lesson.id)} />

        {lesson.quiz?.length ? (
          <section aria-labelledby="lesson-quiz" className="flex flex-col gap-5">
            <h2
              id="lesson-quiz"
              className="font-medium text-xs tracking-wider text-ink-faint uppercase"
            >
              {t('quizTitle')}
            </h2>
            {lesson.quiz.map((q, qi) => {
              const id = questionId(lesson.id, qi);
              const picked = progress.answers[id] ?? null;
              return (
                <Question
                  key={id}
                  q={q}
                  picked={picked}
                  onPick={(pick) => answerQuestion(id, pick, pick === q.answer)}
                  after={
                    picked !== null && picked !== q.answer && progress.reviews[id]
                      ? t('quizComesBack')
                      : null
                  }
                />
              );
            })}
          </section>
        ) : null}

        <div className="flex justify-end border-t border-line pt-5">
          <button
            type="button"
            onClick={() => {
              finishLesson(lesson.id, progress, chapters);
              void navigate(next ? lessonHref(slug, next.id) : contents);
            }}
            className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] bg-brand px-5 py-2.5 text-sm font-medium text-paper hover:brightness-110 pointer-coarse:min-h-11 max-sm:w-full max-sm:justify-center"
          >
            {next ? t('continue') : t('finish')}
            <IconArrowRight className="h-4 w-4" />
          </button>
        </div>
      </article>
    </div>
  );
}
