import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { IconCheck, IconClose } from '../icons';

export interface QuizQuestion {
  question: string;
  options: string[];
  answer: number;
  why: string;
}

/**
 * One multiple-choice question: pick an option, then see the answer explained. In a lesson
 * the pick can change, this being a self-check; in a review the first pick is the answer,
 * so `locked` closes the options once it is made. `after` follows the verdict.
 */
export function Question({
  q,
  picked,
  onPick,
  locked = false,
  after,
}: {
  q: QuizQuestion;
  picked: number | null;
  onPick: (value: number) => void;
  locked?: boolean;
  after?: ReactNode;
}) {
  const { t } = useTranslation('course');
  const answered = picked !== null;
  return (
    // Tagged so an end-to-end test can walk one question's options.
    <div data-quiz-question className="flex flex-col gap-2.5">
      <p className="font-medium text-ink">{q.question}</p>
      <div className="flex flex-col gap-1.5">
        {q.options.map((opt, i) => {
          const right = i === q.answer;
          const chosen = picked === i;
          return (
            <button
              key={opt}
              type="button"
              aria-pressed={chosen}
              disabled={locked && answered && !chosen}
              onClick={() => {
                if (!chosen && !(locked && answered)) onPick(i);
              }}
              className={clsx(
                'rounded-[var(--radius-sm)] border px-3 py-2.5 text-left text-sm transition-colors pointer-coarse:min-h-11',
                !answered && 'border-line text-ink-soft hover:bg-surface-2 hover:text-ink',
                // Mixed into --surface, not over the card: 10% stays under every --tint-max.
                answered &&
                  right &&
                  'bg-[color-mix(in_srgb,var(--positive)_10%,var(--surface))] text-ink',
                answered &&
                  !right &&
                  chosen &&
                  'bg-[color-mix(in_srgb,var(--negative)_10%,var(--surface))] text-ink',
                answered && !right && !chosen && 'border-line text-ink-faint',
                answered && !locked && !chosen && 'hover:text-ink-soft',
              )}
            >
              <span className="flex items-start justify-between gap-2">
                {opt}
                {/* The right option is marked once anything is picked: its tint alone is
                    close to the surface in the dark skins. */}
                {answered && right ? (
                  <IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-positive" />
                ) : chosen ? (
                  <IconClose className="mt-0.5 h-4 w-4 shrink-0 text-negative" />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <div role="status">
        {answered ? (
          <p className="text-sm leading-relaxed text-ink-soft">
            <span
              className={clsx(
                'font-medium',
                picked === q.answer ? 'text-positive' : 'text-negative',
              )}
            >
              {picked === q.answer ? t('quizRight') : t('quizWrong')}
            </span>{' '}
            {q.why}
            {after ? <> {after}</> : null}
          </p>
        ) : locked ? null : (
          <p className="text-xs text-ink-faint">{t('quizHint')}</p>
        )}
      </div>
    </div>
  );
}
