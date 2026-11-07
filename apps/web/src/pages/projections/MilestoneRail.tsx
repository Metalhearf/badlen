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
 * The share of the current leg covered, read logarithmically as the rungs grow by ratio:
 * it is then the share of time spent, matching the server's dates at any rate. A leg from
 * zero is read in euros.
 */
export function legShare(from: number, to: number, net: number): number {
  if (!(to > from)) return 0;
  const raw =
    from > 0 && net > 0 ? Math.log(net / from) / Math.log(to / from) : (net - from) / (to - from);
  if (!Number.isFinite(raw)) return 0;
  return Math.min(Math.max(raw, 0), 1);
}

/** A hard-edged background fill, not a child: the strip's layout test reads these boxes' classes. */
function legFill(share: number, vertical: boolean): CSSProperties {
  const at = `${(share * 100).toFixed(2)}%`;
  return {
    background: `linear-gradient(${vertical ? 'to bottom' : 'to right'}, var(--brand) ${at}, var(--line-strong) ${at})`,
  };
}

/** A rung's month, its distance when past the horizon, or a dash when undatable. */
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

/** An inset ring, since the `border-2` always draws `--line`. */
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

/** The milestones standing up, for a width the row does not fit. */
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
        /* The current leg is split by its dot into two `flex-1` halves, so each half fills
        from twice the share. */
        const above = i === nextIdx ? Math.min(Math.max((railShare ?? 0) * 2 - 1, 0), 1) : null;
        const below = i === nextIdx - 1 ? Math.min(Math.max((railShare ?? 0) * 2, 0), 1) : null;
        // A rule carries the state of the rung it climbs to.
        const aboveDone = reached;
        const belowDone = Boolean(milestones[i + 1]?.reached);
        return (
          <li key={m.threshold} className="flex break-inside-avoid gap-3">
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
      // The strip scrolls and holds nothing focusable, so it must be a tab stop itself.
      tabIndex={0}
    >
      {/* `pt-14`: the caption's second line hangs above the threshold. */}
      <div className="flex min-w-max items-center px-16 pt-14 pb-9">
        {/* The rules grow and the dots do not, so a wide card's slack spreads evenly. */}
        {milestones.map((m, i) => {
          const isNext = i === nextIdx;
          const reached = Boolean(m.reached);
          return (
            <Fragment key={m.threshold}>
              {i > 0 &&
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
