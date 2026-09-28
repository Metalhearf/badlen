import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { Chip } from './ui';
import { windowLabelsShort } from '../lib/windows';

/**
 * The time-window selector: 24h, 7J, 1M, 3M, YTD, 1A, 2A, 3A, 5A, Tout, in that order.
 *
 * One component because it is one control, and a reader meets two of them on one screen.
 * The ten are `TIME_WINDOWS` and not a subset chosen per screen, which is what keeps the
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

       Ten windows is the longest chip row in the app, and ten 44px chips are 448px against
       the 318px a 390px phone leaves inside this card: measured on one line they widened
       the document to 487px. So under a coarse pointer the row takes the card's full
       width, the inset is paid back to the chips, and they go over two lines of five
       rather than shrinking under the thumb they are sized for.

       Five, and not "as many as fit". Left to wrap on its own the row broke nine and one
       on a 1024px tablet, which reads as a control that ran out of room rather than as one
       control. The pointer alone decides it, at every width, because a thumb is a thumb at
       any width and the measure that forced the second line is the thumb's own 44px.

       `flex-wrap` under a fine pointer too: ten chips drawn at their label width are
       458px, which is wider than this card is on a narrow window. Wrapping is what the row
       does instead of spilling out of the card. */
    <div
      className="flex flex-wrap gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5 pointer-coarse:w-full pointer-coarse:gap-0 pointer-coarse:p-0"
      role="group"
      aria-label={label ?? t('netWorth.windowLabel')}
    >
      {TIME_WINDOWS.map((w) => (
        <Chip
          key={w}
          active={w === window}
          onClick={() => onChange(w)}
          aria-pressed={w === window}
          // A fifth of the row each, so the ten share two even lines rather than splitting
          // by label length. The chip's own `min-w-11` is the floor under that share, not
          // a second opinion about it.
          className="pointer-coarse:grow pointer-coarse:basis-1/5"
        >
          {labels[w]}
        </Chip>
      ))}
    </div>
  );
}
