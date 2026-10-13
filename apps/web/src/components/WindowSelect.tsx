import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, windowStart, type TimeWindow } from '@badlen/shared';
import { Select } from './ui';
import { formatDate } from '../lib/preferences';
import { windowLabelsLong } from '../lib/windows';

/**
 * The time-window selector: one trigger carrying the period on screen, and a list of the
 * ten `TIME_WINDOWS` with the date each one reaches back to.
 *
 * A list and no longer ten chips, which is a trade and not an improvement on every count.
 * The ten chips were 458px wide beside a 752px card, so the card's header fell onto two
 * rows from 1280px down; on a 390px phone they took the card's full width over two rows
 * of five, and the control block came to 204px against the 288px of chart it commands.
 * The list is 100px wide at every width and the header holds one row again. What it costs
 * is the press: every change of period now opens something, where ten chips changed it in
 * one. That price was accepted knowingly.
 *
 * The date under each name is what the chips could never carry, and it is the reason the
 * list is worth opening: "3 ans" and "5 ans" are the same two words to a reader whose
 * history starts in 2024, and the date says which of them is a different picture.
 *
 * The ten are `TIME_WINDOWS` and not a subset chosen per screen, which is what keeps the
 * stored default (`readDefaultWindow`) selectable everywhere: a selector that cannot show
 * the state it is in is worse than one entry too many.
 */
export function WindowSelect({
  window: current,
  onChange,
  label,
}: {
  window: TimeWindow;
  onChange: (w: TimeWindow) => void;
  /** What is being chosen, for a reader who arrives on the control from the keyboard. */
  label?: string;
}) {
  const { t } = useTranslation('wealth');
  const long = windowLabelsLong();
  const now = new Date();
  return (
    /* Hung from its right edge: this is the last control of a card header, so a list
       dropped leftwards from its left edge would hang past the card, and `.animate-rise`
       makes every `Card` a stacking context — a panel spilling over that edge is painted
       under the next card rather than over it, and the press meant for it lands there. */
    <Select
      value={current}
      onChange={onChange}
      align="right"
      // The ten at once rather than six and a scrollbar: see `hintBeside` on `Select`.
      hintBeside
      ariaLabel={label ?? t('netWorth.windowLabel')}
      options={TIME_WINDOWS.map((w) => {
        const start = windowStart(now, w);
        return {
          value: w,
          label: long[w],
          hint: start
            ? t('netWorth.windowSince', { date: formatDate(start) })
            : t('netWorth.windowAll'),
        };
      })}
    />
  );
}
