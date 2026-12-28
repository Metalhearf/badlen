import { useRef, useState, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { usePlotArea, useXAxisDomain, useXAxisScale } from 'recharts';
import type { TimelineCategory, TimelineItem } from '@badlen/shared';
import { Button } from '../ui';
import { HoverCard } from '../HoverCard';
import { IconMilestone, timelineIcon } from '../icons';
import { ItemSummary } from './ItemSummary';
import { CategoryChecks } from './CategoryChecks';
import {
  dayTime,
  formatPrecise,
  itemLabel,
  useTimeline,
  useTimelineFilter,
  whenText,
} from '../../lib/timeline';
import { usePrivacyFormat } from '../../lib/privacy';
import { useAnchoredPopover } from '../../lib/useAnchoredPopover';

const PILL = 24;

export interface MarkerFigure {
  label: string;
  value: string;
}

/** A finger's pointer: marks closer than their 38px hit areas then share one. */
export const coarsePointer = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;
const YEAR = 365.25 * 86_400_000;

/** One point on a chart's time axis: a moment, or one end of a period. */
interface Mark {
  time: number;
  item: TimelineItem;
  end: boolean;
}

/**
 * What a chart card needs to draw the reader's markers: the items the shared filter lets
 * through, the filter itself, and the HTML track the pills are portalled into. Given an
 * account, only what is linked to it; given null, nothing at all.
 */
export function useChartMarkers(accountId?: string | null) {
  // Off (null) on a perimeter that is not one account: nothing to fetch for it.
  const { data } = useTimeline(accountId !== null);
  // An account's own chart opens on everything linked to it, its opening included.
  const { shown, setShown } = useTimelineFilter(accountId ? 'band' : 'charts');
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement | null>(null);
  const [track, setTrack] = useState<HTMLDivElement | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const all = (data?.items ?? []).filter(
    (i) => i.onCharts && !i.hidden && (!accountId || i.accountId === accountId),
  );
  const counts = new Map<TimelineCategory, number>();
  for (const i of all) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
  const marks: Mark[] = all
    .filter((i) => shown.includes(i.category))
    .flatMap((item) => [
      { time: dayTime(item.date), item, end: false },
      ...(item.end ? [{ time: dayTime(item.end), item, end: true }] : []),
    ])
    .sort((a, b) => a.time - b.time);
  return {
    counts,
    marks,
    shown,
    setShown,
    open,
    setOpen,
    toggle,
    track,
    setTrack,
    active,
    setActive,
  };
}
export type Markers = ReturnType<typeof useChartMarkers>;

/**
 * Opens the shared filter. The icon and the count stand for the word and its meaning:
 * "6/8" is six of the eight kinds of marker this card has, said in full to screen readers
 * and in the tooltip.
 */
export function MarkersToggle({ m, id }: { m: Markers; id: string }) {
  const { t } = useTranslation('timeline');
  if (m.counts.size === 0) return null;
  const on = [...m.counts.keys()].filter((c) => m.shown.includes(c)).length;
  return (
    <Button
      variant="outline"
      size="sm"
      aria-expanded={m.open}
      aria-controls={id}
      onClick={() => m.setOpen(!m.open)}
      ref={m.toggle}
      title={t('markers.shown', { on, total: m.counts.size })}
    >
      <IconMilestone aria-hidden size={16} />
      <span className="sr-only">{t('markers.shown', { on, total: m.counts.size })}</span>
      <span className="tnum text-ink-faint">
        {on}/{m.counts.size}
      </span>
    </Button>
  );
}

/**
 * A panel hung off the button, not a row of the card: opened in the flow it pushed the
 * chart down by its own height, and the figure the reader was looking at moved away.
 */
export function MarkersFilter({ m, id }: { m: Markers; id: string }) {
  const { t } = useTranslation('timeline');
  const popover = useAnchoredPopover(m.toggle, () => m.setOpen(false));
  if (!m.open) return null;
  return (
    <div
      id={id}
      {...popover.panel}
      className="anchored flex max-h-[min(26rem,calc(100dvh-1rem))] w-[min(24rem,calc(100vw-1rem))] flex-col gap-1.5 overflow-auto overscroll-contain rounded-[var(--radius-sm)] border border-line bg-surface p-3 shadow-[var(--shadow-card)]"
    >
      <CategoryChecks counts={m.counts} shown={m.shown} setShown={m.setShown} />
      <p className="text-xs text-ink-faint">{t('markers.shared')}</p>
    </div>
  );
}

/** The strip under the chart the pills sit on, in HTML so each one is a real button. */
export function MarkerTrack({ m }: { m: Markers }) {
  if (m.counts.size === 0) return null;
  return <div ref={m.setTrack} className="relative h-7" />;
}

/**
 * Inside the chart: a dotted line per marker under the curves, and the pills portalled
 * into the track below, at the same x. Two marks closer than a pill share one, numbered.
 * `year` is for an axis whose points are years counted from today (Projections).
 */
export function ChartMarkers({
  m,
  axis = 'time',
  reading,
}: {
  m: Markers;
  axis?: 'time' | 'year';
  /** What the curve did at that moment, as label and figure pairs; amounts are masked here. */
  reading?: (time: number) => MarkerFigure[] | null;
}) {
  const { t } = useTranslation('timeline');
  const pf = usePrivacyFormat();
  const scale = useXAxisScale();
  const domain = useXAxisDomain();
  const plot = usePlotArea();
  if (!scale || !domain || !plot || domain.length === 0) return null;

  const xOf = (time: number): number | undefined => {
    if (axis === 'time') {
      const [min, max] = domain as number[];
      return time < min! || time > max! ? undefined : scale(time);
    }
    const years = domain as number[];
    const at = years[0]! + (time - Date.now()) / YEAR;
    const lo = Math.floor(at);
    const a = scale(lo);
    const b = scale(lo + 1);
    return a === undefined || b === undefined ? undefined : a + (b - a) * (at - lo);
  };

  const gap = coarsePointer() ? 40 : PILL;
  const groups: { x: number; marks: Mark[] }[] = [];
  for (const mark of m.marks) {
    const x = xOf(mark.time);
    if (x === undefined) continue;
    const last = groups.at(-1);
    if (last && x - last.x < gap) last.marks.push(mark);
    else groups.push({ x, marks: [mark] });
  }

  const lines = (
    <g aria-hidden>
      {groups.map((g, i) => (
        <line
          key={i}
          x1={g.x}
          x2={g.x}
          y1={plot.y}
          y2={plot.y + plot.height}
          stroke={m.active === i ? 'var(--ink-soft)' : 'var(--ink-faint)'}
          strokeOpacity={m.active === i ? 1 : 0.55}
          strokeDasharray={m.active === i ? undefined : '2 3'}
        />
      ))}
    </g>
  );
  if (!m.track || groups.length === 0) return lines;

  // A portal still bubbles through the React tree: without this, focusing a pill shows the
  // chart's own tooltip and clicking one counts as a click on the curve.
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  const pills = (
    <div
      role="group"
      aria-label={t('markers.label')}
      onFocus={stop}
      onBlur={stop}
      onKeyDown={stop}
      onClick={stop}
      onMouseDown={stop}
      onMouseUp={stop}
      onMouseMove={stop}
      onMouseLeave={stop}
      onTouchStart={stop}
      onTouchMove={stop}
      onTouchEnd={stop}
    >
      {groups.map((g, i) => {
        const first = g.marks[0]!;
        const label = first.end
          ? t('markers.end', { label: itemLabel(t, first.item) })
          : itemLabel(t, first.item);
        const when = formatPrecise(
          first.end ? first.item.end! : first.item.date,
          first.end ? (first.item.endPrecision ?? 'day') : first.item.precision,
        );
        const figures = reading?.(first.time) ?? null;
        const Icon = timelineIcon(first.item.type);
        const ahead = first.time > Date.now();
        return (
          <div
            key={i}
            className="absolute top-0.5"
            style={{ left: g.x - PILL / 2 }}
            onPointerEnter={() => m.setActive(i)}
            onPointerLeave={() => m.setActive(null)}
            onFocus={() => m.setActive(i)}
            onBlur={() => m.setActive(null)}
          >
            <HoverCard
              cardClassName="w-max py-2"
              body={
                <span className="flex max-w-64 flex-col">
                  <ItemSummary items={g.marks.map((x) => x.item)} />
                  {figures && figures.length > 0 && (
                    <span className="mt-2 flex flex-col gap-0.5 border-t border-line pt-1.5">
                      {figures.map((f) => (
                        <span key={f.label} className="flex items-baseline justify-between gap-4">
                          <span className="text-ink-soft">{f.label}</span>
                          <span className="tnum whitespace-nowrap text-ink">
                            {pf.text(f.value)}
                          </span>
                        </span>
                      ))}
                    </span>
                  )}
                </span>
              }
            >
              <button
                type="button"
                aria-label={
                  g.marks.length > 1
                    ? t('band.cluster', { date: when, count: g.marks.length })
                    : `${first.end ? when : whenText(t, first.item)}, ${label}`
                }
                className={clsx(
                  'relative inline-flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-medium tnum focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-[8px]',
                  ahead ? 'bg-paper text-ink-soft' : 'bg-ink-soft text-paper',
                  g.marks.some((x) => x.item.approximate) && 'border-dashed',
                )}
                // Inline: the unlayered `*` rule draws every border-colour utility in `--line`.
                style={{ borderColor: 'var(--ink-soft)' }}
              >
                {g.marks.length > 1 ? g.marks.length : <Icon width={13} height={13} aria-hidden />}
              </button>
            </HoverCard>
          </div>
        );
      })}
    </div>
  );
  return (
    <>
      {lines}
      {createPortal(pills, m.track)}
    </>
  );
}
