import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui';
import { formatNumber } from '../../lib/format';

// A milestone above this is not a goal, it is a typo: a thousand billion euros. The cap
// also keeps the figure out of exponential notation, which `String(1e21)` reaches and no
// decimal column accepts.
const OWN_MILESTONE_MAX = 1_000_000_000_000;

/**
 * The rung the reader sets for themselves.
 *
 * One figure and not a list of them, deliberately. A list is a second editor, ordering,
 * removal, a rung typed twice, for a need the default ladder already covers: ten rungs
 * from 4 600 euros to the million is a scale, and what it cannot know is the one figure
 * this particular reader is aiming at. If a composed list turns out to be wanted, it is
 * additive: the column already holds a string, and this field is where it would grow.
 *
 * It travels as a decimal string like every other amount this API takes, and it is stored
 * with the account rather than in this browser, so the goal a reader sets on their phone
 * is the goal their laptop shows them.
 *
 * It is asked for and not offered. A heading, a sentence of help, a labelled field and two
 * buttons held a permanent block under the ladder for a gesture a reader makes once or
 * never, and that block was the page's largest single stretch of room per action taken in
 * it. A button in the ladder's own header opens this, which costs the width of its own
 * words and says what it does; and because that button carries the figure once one is set,
 * a rung already chosen is still one click from being changed or removed.
 */
export function OwnMilestone({
  id,
  stored,
  onChange,
  onClose,
  passed,
  progress,
}: {
  /** What the button that opened this names in its `aria-controls`. */
  id: string;
  stored: string;
  onChange: (next: string) => void;
  /** Closes the panel and puts the focus back on that button. */
  onClose: () => void;
  passed: boolean;
  progress: number;
}) {
  const { t } = useTranslation('analytics');
  const [draft, setDraft] = useState(stored);
  const [refused, setRefused] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);

  // The stored value is the truth. A save from another device lands here on the next load,
  // and a draft left behind must not quietly outrank it.
  useEffect(() => setDraft(stored), [stored]);

  // Opened, the panel puts the caret in the one field it holds, so a reader who pressed
  // the button is already typing; Escape gives up and hands the focus back to the button,
  // which is the only way out of a panel that is about to stop existing.
  useEffect(() => {
    fieldRef.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = draft.trim();
    if (typed === '') {
      setRefused(false);
      onChange('');
      return;
    }
    const value = Number(typed);
    if (!Number.isFinite(value) || value <= 0 || value > OWN_MILESTONE_MAX) {
      setRefused(true);
      return;
    }
    setRefused(false);
    onChange(Number.isInteger(value) ? String(value) : value.toFixed(2));
  };

  return (
    <form
      id={id}
      onSubmit={submit}
      /* Named rather than headed: the button that opens it already carries the heading,
         and a second copy of those two words is exactly the kind of text this panel was
         made to stop paying rent on. The name still reaches a screen reader. */
      aria-label={t('projections.own.title')}
      className="mb-4 rounded-card border border-line p-4"
    >
      <p className="text-xs text-ink-soft">{t('projections.own.help')}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-ink-soft" htmlFor="own-milestone">
          {t('projections.own.label')}
          <input
            ref={fieldRef}
            id="own-milestone"
            type="number"
            inputMode="decimal"
            min={0}
            /* `any`, and not a step of a thousand. The spinner is hidden here, so a step
               buys no arrows to click; what it buys is the browser's own constraint
               validation refusing every figure that is not a round thousand. Type
               323 800 and press, and the form does nothing at all: no request, no
               refusal, no message, Chrome blocks the submit and this field is the only
               thing on screen that could say why. */
            step="any"
            value={draft}
            placeholder={t('projections.own.placeholder')}
            onChange={(e) => setDraft(e.target.value)}
            className="no-spinner w-40 rounded-[var(--radius-sm)] border bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink pointer-coarse:min-h-11"
          />
        </label>
        <Button type="submit" variant="outline">
          {t('projections.own.save')}
        </Button>
        {stored !== '' && (
          <Button type="button" variant="ghost" onClick={() => onChange('')}>
            {t('projections.own.clear')}
          </Button>
        )}
        {/* The trigger above still says "add" while this is open, so the way out at the
            mouse is here, where the three sibling panels put theirs. */}
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('common:close')}
        </Button>
      </div>

      {refused && (
        <p role="alert" className="mt-2 text-xs text-negative">
          {t('projections.own.invalid')}
        </p>
      )}

      {/* A goal already behind them is said in words. Drawing it as a bar would either
          stop at a full rail, which reads as "just arrived", or run past its own end. */}
      {stored !== '' && !refused && passed && (
        <p role="status" className="mt-3 text-xs text-ink-soft">
          {t('projections.own.passed')}
        </p>
      )}
      {stored !== '' && !refused && !passed && (
        <div className="mt-3">
          <p className="text-xs text-ink-soft">
            {t('projections.own.progress', { pct: formatNumber(progress * 100) })}
          </p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${Math.max(progress * 100, 1)}%` }}
            />
          </div>
        </div>
      )}
    </form>
  );
}
