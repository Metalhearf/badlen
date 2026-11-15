import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TIMELINE_CATEGORIES, type TimelineCategory, type TimelineItem } from '@badlen/shared';
import { Button, Card, Chip, SectionTitle } from '../ui';
import { HoverCard } from '../HoverCard';
import { TIMELINE_CATEGORY_ICON, timelineIcon } from '../icons';
import { ItemSummary } from './ItemSummary';
import { coarsePointer } from './ChartMarkers';
import { CategoryChecks } from './CategoryChecks';
import { useUrlChoice } from '../../lib/urlState';
import {
  ageOn,
  dayTime,
  formatPrecise,
  itemLabel,
  useTimelineFilter,
  whenText,
} from '../../lib/timeline';

type Range = 'life' | 'recent' | 'ahead';
const RANGES: Range[] = ['life', 'recent', 'ahead'];
const YEAR = 365.25 * 86_400_000;
/** The track at the band's 860px floor: less the 9rem of lane names, its mr-2 and its ml-5. */
const TRACK_FLOOR = 688;
/** Two points closer than this share of the track (a point's 24px) merge. */
const CLUSTER = (24 / TRACK_FLOOR) * 100;
/** The same under a finger: the 40px a point's hit area spans. */
const CLUSTER_COARSE = (40 / TRACK_FLOOR) * 100;
const ROW = 28;

const yearStart = (t: number, offset = 0) => Date.UTC(new Date(t).getUTCFullYear() + offset, 0, 1);

/** Moments one beside the other until they come too close, then one numbered point. */
function clusters(
  moments: TimelineItem[],
  pct: (iso: string) => number,
  cluster: number,
): TimelineItem[][] {
  const out: TimelineItem[][] = [];
  for (const m of moments) {
    const last = out.at(-1);
    if (last && pct(m.date) - pct(last[0]!.date) < cluster) last.push(m);
    else out.push([m]);
  }
  return out;
}

/** Periods on as few rows as they fit on without overlapping, the first that has room. */
function stack(periods: TimelineItem[], pct: (iso: string) => number, todayPct: number) {
  const rowsEnd: number[] = [];
  return periods.map((p) => {
    const start = pct(p.date);
    const end = p.end ? pct(p.end) : todayPct;
    let row = rowsEnd.findIndex((e) => e < start);
    if (row === -1) row = rowsEnd.push(end) - 1;
    else rowsEnd[row] = end;
    return { item: p, start, end, row };
  });
}

/**
 * The reader's life on one axis: the years and their age on top, a lane per category under
 * them, today as a line and what lies ahead hatched. Below 860px it scrolls sideways inside
 * its card, opened on today; narrower still, its lanes keep only their icon.
 */
export function TimelineBand({
  items,
  birthDate,
  today,
}: {
  items: TimelineItem[];
  birthDate: string | null;
  today: string;
}) {
  const { t } = useTranslation('timeline');
  const [range, setRange] = useUrlChoice<Range>(
    'plage',
    { life: 'vie', recent: 'recent', ahead: 'a-venir' },
    'life',
  );
  const { shown, setShown } = useTimelineFilter('band');
  const [filterOpen, setFilterOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const todayT = dayTime(today);
  // Under a finger, points and rows of bars are spaced past their 40px hit areas.
  const coarse = coarsePointer();
  const rowHeight = coarse ? 40 : ROW;

  const counts = new Map<TimelineCategory, number>();
  for (const i of items) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);

  const ends = items.map((i) => dayTime(i.end ?? i.date));
  let from = Math.min(todayT, ...items.map((i) => dayTime(i.date)));
  let to = Math.max(todayT, ...ends);
  if (range === 'recent') {
    from = todayT - 20 * YEAR;
    to = todayT + YEAR;
  }
  if (range === 'ahead') from = todayT;
  from = yearStart(from);
  to = yearStart(to, 1);
  const pctT = (time: number) => ((time - from) / (to - from)) * 100;
  const pct = (iso: string) => pctT(dayTime(iso));
  const todayPct = pctT(todayT);

  // A band wider than its card opens with today in the middle, not on the reader's birth.
  useLayoutEffect(() => {
    const el = scroller.current;
    const line = el?.querySelector<HTMLElement>('[data-today]');
    if (!el || !line) return;
    const x = line.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    el.scrollLeft = x - el.clientWidth / 2;
  }, [range]);

  const inRange = (i: TimelineItem) =>
    dayTime(i.end ?? (i.ongoing ? today : i.date)) >= from && dayTime(i.date) <= to;
  const lanes = TIMELINE_CATEGORIES.filter((c) => shown.includes(c))
    .map((category) => {
      const own = items.filter((i) => i.category === category && inRange(i));
      const isPeriod = (i: TimelineItem) => i.end !== null || i.ongoing;
      const moments = own.filter((i) => !isPeriod(i));
      const bars = stack(own.filter(isPeriod), pct, todayPct);
      const offset = moments.length > 0 ? 1 : 0;
      const rows = offset + Math.max(0, ...bars.map((b) => b.row + 1));
      return {
        category,
        groups: clusters(moments, pct, coarse ? CLUSTER_COARSE : CLUSTER),
        bars,
        offset,
        rows,
      };
    })
    .filter((l) => l.rows > 0);

  const spanYears = (to - from) / YEAR;
  const step = [1, 2, 5, 10].find((s) => spanYears / s <= 12) ?? 20;
  const ticks: number[] = [];
  for (let y = new Date(from).getUTCFullYear(); Date.UTC(y, 0, 1) <= to; y++) {
    if (y % step === 0) ticks.push(y);
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle title={t('band.title')} />
        <div role="group" aria-label={t('band.range.label')} className="flex flex-wrap gap-1">
          {RANGES.map((r) => (
            <Chip
              key={r}
              active={range === r}
              aria-pressed={range === r}
              onClick={() => setRange(r)}
            >
              {t(`band.range.${r}`)}
            </Chip>
          ))}
        </div>
      </div>

      <div className="sm:hidden">
        <Button
          variant="outline"
          size="sm"
          aria-expanded={filterOpen}
          aria-controls="band-filter"
          onClick={() => setFilterOpen(!filterOpen)}
        >
          {t('band.categories')}
          <span className="tnum text-ink-faint">
            {[...counts.keys()].filter((c) => shown.includes(c)).length}/{counts.size}
          </span>
        </Button>
      </div>
      <div id="band-filter" className={clsx(!filterOpen && 'max-sm:hidden')}>
        <CategoryChecks counts={counts} shown={shown} setShown={setShown} />
      </div>

      {lanes.length === 0 ? (
        <p className="text-sm text-ink-soft">{t('band.none')}</p>
      ) : (
        <div ref={scroller} className="@container overflow-x-auto pb-1">
          <div className="relative min-w-[860px]">
            {/* Ticks, what lies ahead, and today: one layer under every lane. */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-y-0 right-2 left-41 @max-md:left-13"
            >
              {ticks.map((y) => (
                <span
                  key={y}
                  className="absolute inset-y-0 w-px bg-line"
                  style={{ left: `${pctT(Date.UTC(y, 0, 1))}%` }}
                />
              ))}
              <span
                className="absolute inset-y-0 right-0 opacity-60"
                style={{
                  left: `${todayPct}%`,
                  backgroundImage:
                    'repeating-linear-gradient(135deg, var(--line) 0 1px, transparent 1px 7px)',
                }}
              />
              <span
                data-today
                className="absolute top-6 bottom-0 w-0.5 -translate-x-1/2 bg-brand"
                style={{ left: `${todayPct}%` }}
              />
            </div>

            <p className="relative mr-2 mb-1 ml-41 h-5 text-xs font-medium text-brand @max-md:ml-13">
              <span
                className="absolute -translate-x-1/2 whitespace-nowrap"
                style={{ left: `${todayPct}%` }}
              >
                {birthDate ? t('band.todayAge', { age: ageOn(birthDate, today) }) : t('band.today')}
              </span>
            </p>

            <div aria-hidden className="mr-2 mb-1 ml-41 border-b border-line @max-md:ml-13">
              <div className="relative h-5 text-xs text-ink-soft tnum">
                {ticks.map((y) => (
                  <span
                    key={y}
                    className="absolute -translate-x-1/2"
                    style={{ left: `${pctT(Date.UTC(y, 0, 1))}%` }}
                  >
                    {y}
                  </span>
                ))}
              </div>
              {birthDate && (
                <div className="relative h-5 text-xs text-ink-faint tnum">
                  {ticks.map((y) => {
                    const age = y - Number(birthDate.slice(0, 4));
                    return age < 0 ? null : (
                      <span
                        key={y}
                        className="absolute -translate-x-1/2 whitespace-nowrap"
                        style={{ left: `${pctT(Date.UTC(y, 0, 1))}%` }}
                      >
                        {t('band.age', { count: age })}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <ul>
              {lanes.map((lane) => {
                const Icon = TIMELINE_CATEGORY_ICON[lane.category]!;
                return (
                  <li
                    key={lane.category}
                    className="grid grid-cols-[9rem_1fr] border-t border-line first:border-t-0 @max-md:grid-cols-[2rem_1fr]"
                  >
                    {/* Sticky, so a lane scrolled far from its name keeps its icon beside it. */}
                    <span className="sticky left-0 z-10 flex items-center gap-1.5 py-1 pr-2 text-xs text-ink-soft @max-[860px]:bg-surface @max-[860px]:shadow-[inset_-1px_0_0_var(--line)]">
                      <Icon width={14} height={14} aria-hidden className="shrink-0" />
                      <span className="@max-md:sr-only">{t(`category.${lane.category}`)}</span>
                    </span>
                    <div
                      className="relative mr-2 ml-5"
                      style={{ height: lane.rows * rowHeight + 8 }}
                    >
                      {lane.groups.map((group) => (
                        <Point
                          key={group[0]!.key}
                          group={group}
                          left={pct(group[0]!.date)}
                          today={today}
                        />
                      ))}
                      {lane.bars.map(({ item, start, end, row }) => (
                        <Bar
                          key={item.key}
                          item={item}
                          start={Math.max(0, start)}
                          end={Math.min(100, end)}
                          todayPct={todayPct}
                          top={4 + (lane.offset + row) * rowHeight}
                        />
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}

/** One moment, or several close enough to share a point: filled past, hollow ahead. */
function Point({ group, left, today }: { group: TimelineItem[]; left: number; today: string }) {
  const { t } = useTranslation('timeline');
  const first = group[0]!;
  const last = group.at(-1)!;
  const ahead = first.date > today;
  const Icon = timelineIcon(first.type);
  const from = formatPrecise(first.date, first.precision);
  const to = formatPrecise(last.date, last.precision);
  const label =
    group.length === 1
      ? `${whenText(t, first)}, ${itemLabel(t, first)}`
      : from === to
        ? t('band.cluster', { date: from, count: group.length })
        : t('band.clusterSpan', { from, to, count: group.length });
  return (
    <div className="absolute top-1 -translate-x-1/2" style={{ left: `${left}%` }}>
      <HoverCard body={<ItemSummary items={group} />} detached cardClassName="w-64">
        <button
          type="button"
          aria-label={label}
          className={clsx(
            'relative inline-flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-medium tnum focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-[8px]',
            ahead ? 'bg-paper text-ink-soft' : 'bg-ink-soft text-paper',
            group.some((i) => i.approximate) && 'border-dashed',
          )}
          // Inline: the unlayered `*` rule draws every border-colour utility in `--line`.
          style={{ borderColor: 'var(--ink-soft)' }}
        >
          {group.length > 1 ? group.length : <Icon width={13} height={13} aria-hidden />}
        </button>
      </HoverCard>
    </div>
  );
}

/** A period: solid up to today, dotted where it lies ahead, fading out while it runs. */
function Bar({
  item,
  start,
  end,
  todayPct,
  top,
}: {
  item: TimelineItem;
  start: number;
  end: number;
  todayPct: number;
  top: number;
}) {
  const { t } = useTranslation('timeline');
  const label = itemLabel(t, item);
  const Icon = timelineIcon(item.type);
  const pastEnd = Math.min(end, todayPct);
  const width = Math.max(end - start, 0.6);
  const solid = end <= todayPct ? 100 : ((pastEnd - start) / width) * 100;
  return (
    <div className="absolute" style={{ left: `${start}%`, width: `${width}%`, top }}>
      <HoverCard
        body={<ItemSummary items={[item]} />}
        detached
        cardClassName="w-64"
        className="w-full"
      >
        <button
          type="button"
          aria-label={`${whenText(t, item)}, ${label}`}
          className={clsx(
            '@container relative block h-5 w-full rounded-[var(--radius-sm)] border text-left text-[11px] leading-[18px] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[13px] pointer-coarse:after:-inset-y-[10px]',
            item.approximate && 'border-dashed',
          )}
          style={{
            backgroundImage: item.ongoing
              ? `linear-gradient(90deg, var(--surface-2) ${Math.max(solid, 0)}%, transparent)`
              : `linear-gradient(90deg, var(--surface-2) ${solid}%, transparent ${solid}%)`,
            borderColor: 'var(--ink-faint)',
            borderRightStyle: solid < 100 ? 'dashed' : undefined,
          }}
        >
          {/* Truncated inside, so the clipping leaves the finger's wider box alone. Too short
              for a few letters, the bar shows what kind of period it is, as a point does. */}
          <span className="block truncate px-1.5 @max-[3rem]:hidden">{label}</span>
          <Icon
            width={11}
            height={11}
            aria-hidden
            className="mx-auto mt-[3px] hidden text-ink-soft @max-[3rem]:block"
          />
        </button>
      </HoverCard>
    </div>
  );
}
