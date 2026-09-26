import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { Chip } from './ui';
import { windowLabelsShort } from '../lib/windows';

/**
 * The time-window selector: 24h, 7J, 1M, 3M, YTD, 1A, Tout, in that order.
 *
 * One component because it is one control, and a reader meets two of them on one screen.
 * The seven are `TIME_WINDOWS` and not a subset chosen per screen, which is what keeps the
 * stored default (`readDefaultWindow`) selectable everywhere: a selector that cannot show
 * the state it is in is worse than one chip too many.
 */
export function WindowChips({
  window,
  onChange,
  label,
}: {
  window: TimeWindow;
  onChange: (w: TimeWindow) => void;
  /** What is being chosen, for a reader who arrives on the group from the keyboard. */
  label?: string;
}) {
  const { t } = useTranslation('wealth');
  const labels = windowLabelsShort();
  return (
    /* The frame the allocation card's view pair is drawn in, down to the numbers: the two
       controls are the same question asked twice, so they are one drawing.

       Seven windows is the longest chip row in the app, and seven 44px chips plus the
       group's border, inset and gaps do not fit a phone. So where the floor applies and
       the room is short, the row takes the card's full width and the inset is paid back to
       the chips, which share it evenly and land on 44 square.

       Two conditions, and two different questions. The chips take their floor from the
       pointer alone, because a thumb is a thumb at any width; redistributing the group's
       width is about room, so it asks for one too. */
    <div
      className="flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5 max-lg:pointer-coarse:w-full max-lg:pointer-coarse:gap-0 max-lg:pointer-coarse:p-0"
      role="group"
      aria-label={label ?? t('netWorth.windowLabel')}
    >
      {TIME_WINDOWS.map((w) => (
        <Chip
          key={w}
          active={w === window}
          onClick={() => onChange(w)}
          aria-pressed={w === window}
          // `flex-1` is `flex: 1 1 0%`, so the seven share the row evenly rather than by
          // label length. The chip's own `min-w-11` is the floor under that share, not a
          // second opinion about it.
          className="max-lg:pointer-coarse:flex-1"
        >
          {labels[w]}
        </Chip>
      ))}
    </div>
  );
}
