import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { Chip } from './ui';
import { windowLabelsShort } from '../lib/windows';

/**
 * The time-window selector: 24h, 7J, 1M, 3M, YTD, 1A, Tout, in that order.
 *
 * One component because it is one control. It sits at the top of the dashboard, at the
 * top of the rebuilt accounts screen, and inside the Performance tab of a category and
 * of an account, and a reader meets two of those on one screen: the wealth curve's bar
 * and, two hundred pixels below it, the bar of the category they opened. Written twice,
 * the day one of them gained or lost a window would be the day the two stopped agreeing
 * about what a period is.
 *
 * The seven are `TIME_WINDOWS` and not a subset chosen per screen, which is also what
 * keeps the stored default (`readDefaultWindow`) selectable everywhere: a bar missing
 * "Tout" opens with no chip lit for the reader whose preference is Tout, and a selector
 * that cannot show the state it is in is worse than one chip too many.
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
    /* The frame the allocation card's own view pair is drawn in, down to the numbers:
       `--radius-sm` outside, 2px of inset, `rounded` chips inside. The two controls sit
       two hundred pixels apart on the dashboard and are the same question asked twice, so
       they are one drawing; `ui.tsx` holds why the chosen chip is a box and not a fill.

       Seven windows is the longest chip row in the app, and the only one that cannot
       simply take a 44px minimum on each: seven of them are 308px, and 308px is the whole
       card at 390px, before this group's own border, inset and six gaps. So where the
       floor applies and the room is short, the row is given the card's full width and the
       inset is paid back to the chips, which then share it evenly and land on 44 square.
       The group keeps its border and its shape; what goes is the 2px that was never doing
       anything a thumb could use.

       Two conditions, and they are two different questions. The chips take their floor
       from the pointer alone (`Chip` carries it), because a thumb is a thumb at any width.
       Redistributing the group's own width is about room, so it also asks for one: a
       tablet in landscape has 44px chips and a thousand pixels of card, and stretching the
       row across all of it would answer a crowding that is not there. Under a fine pointer
       it is the group it always was: `w-auto`, `p-0.5`, `gap-1`, chips sized by their
       labels. */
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
          // label length: "24h" and "Tout" get the same 44px. The chip's own `min-w-11` is
          // the floor under that share, not a second opinion about it, and it is what the
          // two of them agree on here. It rides with the row's full width above, because
          // sharing a width evenly only means anything once there is a full width to share.
          className="max-lg:pointer-coarse:flex-1"
        >
          {labels[w]}
        </Chip>
      ))}
    </div>
  );
}
