import { Fragment, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '../../lib/privacy';
import {
  beyondHorizon,
  formatMonth,
  formatThreshold,
  PROJECTION_HORIZON_YEARS,
  type Milestone,
} from './milestone';

// Small inline checkmark (no dedicated icon in the exported lucide set).
function CheckMark() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 6 9 17l-5-5"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * How far the reader has come between the rung behind them and the one ahead, as a share
 * of that leg. This is what colours the rail, and what the sentence above it says out loud.
 *
 * **The scale it is measured on.** The rail gives every rung the same slot: lying down, the
 * rule between two dots is one `w-28 grow` whatever the two amounts are; standing up, one
 * row per rung. So a pixel of rail is not a euro, and the ladder's own rungs say how far
 * from a euro it is, ten of them from 4 600 to 1 000 000, with gaps running from 8 600
 * to 292 500 euros but ratios only from 1,33 to 2,87. A rank scale over rungs that grow by
 * ratio is a logarithmic axis, so the share inside one leg is read logarithmically too.
 *
 * That is not a preference between two roundings, it is the difference between agreeing
 * with the rest of the card and contradicting it. The server dates an unreached rung with
 * `t = log(rung / net) / log(1 + rate)`, and the same logarithm here means the share is
 * exactly the share of *time* already spent on the leg, at any constant rate, the rate
 * cancels, which is also why moving the growth field does not move the colour. Filled to
 * 55 %, the rail says 45 % of the months still separate the reader from the date printed
 * under the next dot. Read in euros the same reader would be at 42 %, and the colour and
 * the date would be telling them two different things about one leg.
 *
 * Zero is not a rung, and on that scale it is infinitely far from the first one. So a leg
 * that starts from nothing is read in euros instead, which is the only honest reading of
 * "a fifth of 4 600 euros"; the rail draws no such leg (see `railShare` at the call site).
 */
export function legShare(from: number, to: number, net: number): number {
  if (!(to > from)) return 0;
  const raw =
    from > 0 && net > 0 ? Math.log(net / from) / Math.log(to / from) : (net - from) / (to - from);
  if (!Number.isFinite(raw)) return 0;
  return Math.min(Math.max(raw, 0), 1);
}

/**
 * The background that draws one piece of rail: brand up to where the reader stands, the
 * untravelled line after it, both stops on the same percentage so the edge is hard and the
 * eye can read a position off it rather than a fade.
 *
 * A background and not a child element, deliberately: the rail's boxes are laid out to the
 * pixel either way (a fixed-width rule that shares out the card's slack lying down, a
 * `flex-1` half-rule standing up), and an absolutely positioned fill would need `relative`
 * on boxes whose class list is what the strip's own layout test reads.
 */
function legFill(share: number, vertical: boolean): CSSProperties {
  const at = `${(share * 100).toFixed(2)}%`;
  return {
    background: `linear-gradient(${vertical ? 'to bottom' : 'to right'}, var(--brand) ${at}, var(--line-strong) ${at})`,
  };
}

/**
 * The month a rung was crossed, or the month it is dated for, or why it carries no date.
 *
 * A date past the horizon the card draws is replaced by the distance itself: "au-delà de
 * 40 ans" is what the model really says there, where "avr. 2149" dressed the same
 * statement as a forecast. A rung with no date at all keeps the dash: the rate is zero or
 * negative, or the net worth is, and there is no distance to state either.
 */
function RungDate({ milestone, isNext }: { milestone: Milestone; isNext: boolean }) {
  const { t } = useTranslation('analytics');
  if (milestone.reached) {
    return (
      <span className="inline-flex items-center gap-1 tnum text-positive">
        <CheckMark />
        {formatMonth(milestone.reached)}
      </span>
    );
  }
  if (milestone.projected && !beyondHorizon(milestone.projected)) {
    return (
      <span className={`tnum ${isNext ? 'font-medium text-brand' : 'text-ink-faint'}`}>
        {formatMonth(milestone.projected)}
      </span>
    );
  }
  if (milestone.projected) {
    return (
      <span className="text-ink-faint">
        {t('projections.scale.beyond', { years: PROJECTION_HORIZON_YEARS })}
      </span>
    );
  }
  return <span className="text-ink-faint">—</span>;
}

/**
 * A dot's fill. Its `border-2` always draws `--line`, so a rung ahead painted `bg-line` was
 * one flat disc of the card's own edge colour, gone on a dark paper; the inset ring is what
 * the border cannot carry.
 */
function dotFill(reached: boolean, isNext: boolean): string {
  if (reached) return 'bg-positive';
  return isNext
    ? 'bg-surface shadow-[inset_0_0_0_2px_var(--brand)]'
    : 'bg-surface shadow-[inset_0_0_0_2px_var(--ink-faint)]';
}

interface RailProps {
  milestones: Milestone[];
  /** The first rung ahead of the reader, or -1 when every one is behind them. */
  nextIdx: number;
  /** How much of the leg in progress is covered, when there is a piece of rail for it. */
  railShare: number | null;
  caption: (m: Milestone) => string;
}

/**
 * The same milestones, standing up, when the row of them does not fit. Lying down it hid
 * 900 px of itself at 390 px: sixteen of its twenty-two texts were drawn outside the card,
 * thresholds and dates alike, and nothing on screen said a sideways swipe was needed. The
 * dot, its rule to the one above and the three states they carry all survive the turn, so
 * the shape a reader learned on a desktop is the shape they meet on a phone.
 */
export function MilestoneLadder({
  milestones,
  nextIdx,
  railShare,
  caption,
  label,
}: RailProps & { label: string }) {
  return (
    // Two columns on a wide card: every row draws its own piece of rail, so it wraps whole.
    <ol className="max-w-[26rem] gap-x-10 py-2 @2xl:max-w-none @2xl:columns-2" aria-label={label}>
      {milestones.map((m, i) => {
        const isNext = i === nextIdx;
        const reached = Boolean(m.reached);
        /* The leg the reader is on is cut in two by the dot it runs into: its
           first half is the rule under the rung behind them, its second the rule
           over the rung ahead. So a share of the whole leg is a share of twice
           the half it lands in, and the half it does not reach draws nothing.
           The two halves are each `flex-1` of a row, and the rows hold the same
           three lines, so they measure the same to within a pixel or two; that
           is the one approximation in the figure, and it is smaller than the
           rounding the sentence above the rail already does.
           Colour says which of the three states a piece of rail is in: the house
           green for a leg entirely behind them, brand for the leg in progress,
           the colour the next dot is already ringed in, and the plain line
           ahead. */
        const above = i === nextIdx ? Math.min(Math.max((railShare ?? 0) * 2 - 1, 0), 1) : null;
        const below = i === nextIdx - 1 ? Math.min(Math.max((railShare ?? 0) * 2, 0), 1) : null;
        // A rule carries the state of the rung it climbs to, never of the one it
        // leaves: read the other way round, the half under a reached rung stayed
        // green all the way to an unreached one, and every reader on the ladder
        // was shown a leg exactly half done whatever their real position.
        const aboveDone = reached;
        const belowDone = Boolean(milestones[i + 1]?.reached);
        return (
          <li key={m.threshold} className="flex break-inside-avoid gap-3">
            {/* The rail: the rule joining this milestone to the one above, then the
                dot itself, in one column so the dots line up whatever the row holds. */}
            <div className="flex w-4 shrink-0 flex-col items-center">
              <div
                className={`w-0.5 flex-1 ${i === 0 || above !== null ? '' : aboveDone ? 'bg-positive/50' : 'bg-line-strong'}`}
                style={i === 0 || above === null ? undefined : legFill(above, true)}
              />
              <span
                className={`shrink-0 rounded-full border-2 ${isNext ? 'h-5 w-5' : 'h-3.5 w-3.5'} ${dotFill(reached, isNext)}`}
              />
              <div
                className={`w-0.5 flex-1 ${i === milestones.length - 1 || below !== null ? '' : belowDone ? 'bg-positive/50' : 'bg-line-strong'}`}
                style={
                  i === milestones.length - 1 || below === null ? undefined : legFill(below, true)
                }
              />
            </div>
            <div className="grid flex-1 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-2.5">
              <span className="min-w-0">
                <span
                  className={`whitespace-nowrap font-display tracking-tight tnum ${isNext ? 'text-base text-brand' : reached ? 'text-ink' : 'text-ink-soft'}`}
                >
                  <Money>{formatThreshold(m.threshold)}</Money>
                </span>
                <span className={`block text-xs ${m.custom ? 'text-brand' : 'text-ink-faint'}`}>
                  {caption(m)}
                </span>
              </span>
              <span className="whitespace-nowrap text-xs">
                <RungDate milestone={m} isNext={isNext} />
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** The milestones lying down: one row of dots, scrolled sideways when it runs long. */
export function MilestoneStrip({ milestones, nextIdx, railShare, caption }: RailProps) {
  return (
    <div
      className="overflow-x-auto"
      // The milestone strip scrolls sideways and holds nothing focusable, so
      // without this a keyboard has no way to reach the milestones past the
      // fold. Every other scrolling area of the app contains links or inputs,
      // which is why this is the only one that needs it.
      tabIndex={0}
    >
      {/* `pt-14` and not `py-9`: the caption hangs a second line above the
          threshold, and 36px of padding drew it outside the card. */}
      <div className="flex min-w-max items-center px-16 pt-14 pb-9">
        {/* The rules `grow` and the dots do not, so the extra room a wide card has
        over `stripWidth` is shared out between the milestones instead of piling
        up past the last one. Without it the row was laid out at its floor and
        left flush: at a 1 600 px window the card gave its content 1 262 px, the
        last dot sat 94 px short of the inner edge and the first sat 48 px from
        its own, which is the lopsided rail this fixes. Sharing the slack only
        ever pushes the labels apart, so nothing that reads today starts
        colliding on a wider screen. What stays either side is the dot's radius
        plus the `px-16` gutter the outermost labels hang into, which is sized
        in the note on `stripWidth`. */}
        {milestones.map((m, i) => {
          const isNext = i === nextIdx;
          const reached = Boolean(m.reached);
          return (
            <Fragment key={m.threshold}>
              {i > 0 &&
                /* One rule per leg lying down, so the share the reader has
                   covered is the share of this one box, filled from the left --
                   the way the ladder climbs. Brand up to their position and the
                   plain line after it, against the green of the legs already
                   behind them. */
                (i === nextIdx && railShare !== null ? (
                  <div className="h-0.5 w-28 shrink-0 grow" style={legFill(railShare, false)} />
                ) : (
                  <div
                    className={`h-0.5 w-28 shrink-0 grow ${reached ? 'bg-positive/50' : 'bg-line-strong'}`}
                  />
                ))}
              <div className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                <span
                  className={`${isNext ? 'h-5 w-5' : 'h-3.5 w-3.5'} rounded-full border-2 ${dotFill(reached, isNext)}`}
                />
                <span
                  className={`absolute -top-13 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] ${m.custom ? 'text-brand' : 'text-ink-faint'}`}
                >
                  {caption(m)}
                </span>
                <span
                  className={`absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap font-display tracking-tight tnum ${isNext ? 'text-base text-brand' : reached ? 'text-ink' : 'text-ink-soft'}`}
                >
                  <Money>{formatThreshold(m.threshold)}</Money>
                </span>
                <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs">
                  <RungDate milestone={m} isNext={isNext} />
                </span>
              </div>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
