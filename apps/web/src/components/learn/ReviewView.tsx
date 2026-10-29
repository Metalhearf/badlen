import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card } from '../ui';
import { IconArrowRight, IconChevronLeft } from '../icons';
import {
  answerReview,
  dueReviews,
  REVIEW_DAYS,
  useProgress,
  type Review,
} from '../../lib/courseProgress';
import { questionId } from '../../lib/courseLegacy';
import { Question } from './Question';
import { backLink, lessonHref, ProgressBar, useChapters, useCourse } from './CourseView';

/** The day's missed questions, one at a time; the first pick decides when each comes back. */
export function ReviewView() {
  const { t } = useTranslation('course');
  const chapters = useChapters();
  const progress = useProgress();
  useCourse(chapters, progress);
  // Fixed at the first answer, which moves a question out of today's list; until then it
  // follows the store, which the server and the demo sample fill after the first render.
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const queue = frozen ?? dueReviews(progress);
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<Review | null>(null);
  // "Next" and "Finish" go away with the question they closed: the keyboard restarts at the top.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (at > 0) heading.current?.focus();
  }, [at]);

  // Each id names a lesson and a question in it; one the text no longer has is skipped.
  const items = queue.flatMap((id) => {
    for (const c of chapters) {
      for (const l of c.lessons) {
        const q = l.quiz?.findIndex((_, qi) => questionId(l.id, qi) === id) ?? -1;
        if (q >= 0) return [{ id, chapter: c.slug, lesson: l, q: l.quiz![q]! }];
      }
    }
    return [];
  });
  const item = items[at];

  const back = (
    <Link to="/apprendre" className={backLink}>
      <IconChevronLeft className="h-4 w-4" />
      {t('back')}
    </Link>
  );

  if (!item) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col items-start gap-6">
        {back}
        <h1
          ref={heading}
          tabIndex={-1}
          className="font-display text-3xl tracking-tight outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('reviewHeading')}
        </h1>
        <Card className="w-full">
          <p role="status" className="text-sm text-ink-soft">
            {items.length ? t('reviewDone') : t('reviewNone')}
          </p>
        </Card>
      </div>
    );
  }

  const comesBack = !outcome
    ? null
    : outcome.step >= REVIEW_DAYS.length
      ? t('reviewRetired')
      : outcome.step === 0
        ? t('reviewTomorrow')
        : t('reviewIn', { count: REVIEW_DAYS[outcome.step] });
  const last = at === items.length - 1;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {back}
      <header className="flex flex-col gap-2">
        <h1
          ref={heading}
          tabIndex={-1}
          className="font-display text-3xl tracking-tight outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {t('reviewHeading')}
        </h1>
        <div className="flex items-center gap-3">
          <ProgressBar
            pct={Math.round((at / items.length) * 100)}
            label={t('reviewProgress', { n: at + 1, total: items.length })}
            className="flex-1"
          />
          <span className="tnum shrink-0 font-mono text-xs text-ink-soft">
            {t('reviewProgress', { n: at + 1, total: items.length })}
          </span>
        </div>
      </header>

      <Card className="flex flex-col gap-4">
        <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
          {item.lesson.title}
        </span>
        <Question
          key={item.id}
          q={item.q}
          picked={picked}
          locked
          onPick={(pick) => {
            setFrozen(queue);
            setPicked(pick);
            setOutcome(answerReview(item.id, pick, pick === item.q.answer));
          }}
          after={comesBack}
        />
        {picked !== null && (
          <div className="flex items-center justify-between gap-4 border-t border-line pt-4 max-sm:flex-col-reverse max-sm:items-stretch">
            <Link
              to={lessonHref(item.chapter, item.lesson.id)}
              className="text-sm font-medium text-brand hover:underline max-sm:text-center"
            >
              {t('reviewLesson')}
            </Link>
            <button
              type="button"
              onClick={() => {
                setAt(at + 1);
                setPicked(null);
                setOutcome(null);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-brand px-4 py-2.5 text-sm font-medium text-paper hover:brightness-110 pointer-coarse:min-h-11"
            >
              {last ? t('reviewFinish') : t('reviewNext')}
              <IconArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}
