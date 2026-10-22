import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, windowStart, type TimeWindow } from '@badlen/shared';
import { Button, DateField, Select } from './ui';
import { formatDate } from '../lib/preferences';
import { periodReversed } from '../lib/transactionFilters';
import { windowLabelsLong } from '../lib/windows';
import { periodLabel, type Period } from '../lib/period';

/**
 * The period selector: one trigger carrying the period on screen, a list of the ten
 * `TIME_WINDOWS` with the date each one reaches back to, and under them the two dates a
 * reader can type instead.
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
 * the state it is in is worse than one entry too many. A screen whose periods are not
 * those ten at all passes `windows` — /budget, where a day is no budget and six months is.
 *
 * **The plage is an entry at the foot of the list and not an eleventh shortcut.** It is
 * the rare answer: the list opens exactly as it did for the readers who want one of the
 * ten, and the two boxes cost nothing to anybody who never asks for them. The dates the
 * reader typed stay in those boxes after a shortcut is picked, so the way back to them is
 * the same two clicks as the way out.
 */
export function WindowSelect<W extends string = TimeWindow>({
  period,
  onChange,
  label,
  windows,
  align = 'right',
}: {
  period: Period<W>;
  onChange: (p: Period<W>) => void;
  /** What is being chosen, for a reader who arrives on the control from the keyboard. */
  label?: string;
  /** Which edge the panel hangs from; see the note on the `Select` below. */
  align?: 'left' | 'right';
  /**
   * The shortcuts this screen offers, in order, each with the day it reaches back to —
   * null where it reaches back to nothing. Defaults to the ten `TIME_WINDOWS`.
   */
  windows?: { window: W; label: string; start: Date | null }[];
}) {
  const { t } = useTranslation('wealth');
  // The refusal a reversed plage meets is the one the operations filter already shows for
  // it, word for word: it is the same mistake, and a second sentence saying so would be a
  // second sentence to keep true.
  const { t: tPages } = useTranslation('pages');
  const now = new Date();
  const long = windowLabelsLong();
  const entries =
    windows ??
    TIME_WINDOWS.map((w) => ({ window: w as W, label: long[w], start: windowStart(now, w) }));
  const [from, setFrom] = useState(period.kind === 'range' ? period.from : '');
  const [to, setTo] = useState(period.kind === 'range' ? period.to : '');
  const reversed = periodReversed({ from, to });
  return (
    /* Hung from its right edge where it is the last control of a card header, since a
       list dropped leftwards from its left edge would hang past the card, and
       `.animate-rise` makes every `Card` a stacking context — a panel spilling over that
       edge is painted under the next card rather than over it, and the press meant for it
       lands there. A control at the left of a page-level row hangs the other way for the
       same reason: measured on /budget, the 262px panel reached x=105, under the 248px
       sidebar, which took the press on the dates entry. */
    <Select<string>
      /* A plage is no entry of the list, so it travels as the value `Select` shows when
         it recognises none: the trigger reads the two days in the reader's own notation,
         and no shortcut is marked as selected while it is on. */
      value={period.kind === 'window' ? period.window : periodLabel(period)}
      // Only shortcuts are entries of the list, so only a shortcut ever comes back.
      onChange={(w) => onChange({ kind: 'window', window: w as W })}
      align={align}
      // The ten at once rather than six and a scrollbar: see `hintBeside` on `Select`.
      hintBeside
      ariaLabel={label ?? t('netWorth.windowLabel')}
      options={entries.map((e) => ({
        value: e.window as string,
        label: e.label,
        hint: e.start
          ? t('netWorth.windowSince', { date: formatDate(e.start) })
          : t('netWorth.windowAll'),
      }))}
      more={{
        label: t('netWorth.windowCustom'),
        back: t('netWorth.windowShortcuts'),
        panel: (done) => (
          <div className="flex flex-col gap-2 px-2 pb-1">
            {/* The pair keeps the height of the notes the two boxes can carry, showing or
                not. `DateField` drops the line naming the day it read as soon as that text
                is rewritten, which happens on the way out of the box — the same gesture as
                the press on the button below: the button rose 22px between the press and
                the release, and the press landed under it. 156px is the two dense boxes
                with their labels and one line of note each. */}
            <div className="flex min-h-[9.75rem] flex-col gap-2">
              <DateField
                autoFocus
                dense
                label={t('netWorth.windowFrom')}
                value={from}
                onChange={setFrom}
              />
              <DateField dense label={t('netWorth.windowTo')} value={to} onChange={setTo} />
            </div>
            {reversed && (
              <p role="alert" className="text-xs text-negative">
                {tPages('transactions.filters.periodReversed')}
              </p>
            )}
            {/* Nothing is applied on a half-filled pair: a reader still typing the second
                day would otherwise redraw the page against a plage they have not asked
                for yet. */}
            <Button
              size="sm"
              type="button"
              disabled={!from || !to || reversed}
              onClick={() => {
                onChange({ kind: 'range', from, to });
                done();
              }}
            >
              {t('netWorth.windowApply')}
            </Button>
          </div>
        ),
      }}
    />
  );
}
